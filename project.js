import { auth, db } from "./firebase-config.js";
import {
  doc, getDoc, addDoc, updateDoc, collection, serverTimestamp,
  query, getDocs, increment, onSnapshot, orderBy, limit
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { logActivity } from "./activity.js";

const projectId = localStorage.getItem("currentProjectId");
let currentUid = null; 
let currentUserName = "User"; 

// --- Helper Functions ---
function calculateAchievements(points) {
    const level = Math.floor(points / 50) + 1;
    const badges = [];
    if (points >= 10) badges.push("Quick Starter");
    if (points >= 50) badges.push("Team Player");
    if (points >= 100) badges.push("Task Master");
    if (points >= 200) badges.push("MVP Bulan Ini");
    return { level, badges }; 
}

async function updateRewards(uid) {
    const userRef = doc(db, "users", uid);
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) return;

    const data = userSnap.data();
    const { level, badges } = calculateAchievements(data.points || 0);
    
    if (data.level !== level || JSON.stringify(data.badges) !== JSON.stringify(badges)) {
        await updateDoc(userRef, { level, badges });
        if (data.level !== level) {
            logActivity(uid, currentUserName, `Naik ke Level ${level}!`, "reward");
        }
    }
    loadProfile(); 
}

async function loadProfile() {
    if (!currentUid) return;
    const d = (await getDoc(doc(db, "users", currentUid))).data();
    currentUserName = d.name || "User";

    const setTxt = (id, txt) => { const el = document.getElementById(id); if(el) el.innerText = txt; };
    setTxt("userPoints", d.points || 0);
    setTxt("userLevel", d.level || 1);
    
    const badgeEl = document.getElementById("userBadges");
    if (badgeEl) {
        badgeEl.innerHTML = (d.badges||[]).map(b => `<span class="badge bg-primary-kolabo me-1">${b}</span>`).join('') || "-";
    }
}

async function updateTaskStatus(projectId, taskId, status, title) {
    const next = status === "todo" ? "doing" : status === "doing" ? "done" : "todo"; 
    await updateDoc(doc(db, "projects", projectId, "tasks", taskId), { status: next });

    if (next === "done" && status !== "done") { 
        await updateDoc(doc(db, "users", currentUid), { points: increment(10) });
        await logActivity(currentUid, currentUserName, `Selesai: "${title}" (+10 Poin)`, "task");
        await updateRewards(currentUid); 
    }
    // Reload tasks setelah update
    loadTasks(projectId);
}

// FUNGSI BARU: Update UI Progress Bar
function updateProgressBar(total, done) {
    const bar = document.getElementById("projectProgressBar");
    const text = document.getElementById("progressText");
    
    let percent = 0;
    if (total > 0) {
        percent = Math.round((done / total) * 100);
    }

    if(bar) {
        bar.style.width = `${percent}%`;
        // Ubah warna bar jika selesai 100%
        if(percent === 100) {
            bar.className = "progress-bar bg-success";
        } else {
            bar.className = "progress-bar bg-primary";
        }
    }
    if(text) text.innerText = `${percent}% Completed`;
}

// PERBAIKAN UTAMA: Menghapus 'orderBy' dari Query Firestore
async function loadTasks(pid) {
    // Query dasar tanpa orderBy (anti-error index)
    const q = collection(db, "projects", pid, "tasks");
    const snap = await getDocs(q);
    
    const lists = { todo: document.getElementById("todoList"), doing: document.getElementById("doingList"), done: document.getElementById("doneList") };
    
    if (!lists.todo) return;
    Object.values(lists).forEach(el => el.innerHTML = "");

    let totalTasks = 0;
    let doneTasks = 0;
    let tasksArray = [];

    // 1. Ambil semua data dulu
    snap.forEach(d => {
        const t = d.data();
        t.id = d.id; // Simpan ID dokumen
        tasksArray.push(t);
    });

    // 2. Sort data menggunakan JavaScript (Client-side)
    tasksArray.sort((a, b) => {
        const timeA = a.createdAt ? a.createdAt.seconds : 0;
        const timeB = b.createdAt ? b.createdAt.seconds : 0;
        return timeA - timeB; // Ascending (Lama ke Baru)
    });

    // 3. Render ke HTML & Hitung Statistik
    tasksArray.forEach(t => {
        // Hitung Progress
        totalTasks++;
        if (t.status === 'done') doneTasks++;

        const li = document.createElement("li");
        li.className = "list-group-item bg-white mb-2 border rounded shadow-sm project-card"; 
        
        // UI Card Task
        li.innerHTML = `
            <div class="d-flex justify-content-between align-items-center">
                <span class="fw-bold text-dark">${t.title}</span>
                ${t.status==='done'?'<i class="bi bi-check-circle-fill text-success"></i>':''}
            </div>
            <div class="d-flex justify-content-between mt-1">
                <small class="text-muted" style="font-size:0.7rem">
                    <i class="bi bi-person-circle me-1"></i> ${t.status.toUpperCase()}
                </small>
            </div>
        `;
        
        li.style.cursor = "pointer";
        li.onclick = () => updateTaskStatus(pid, t.id, t.status, t.title);
        
        if (lists[t.status]) lists[t.status].appendChild(li);
    });

    // 4. Update Progress Bar setelah semua dihitung
    updateProgressBar(totalTasks, doneTasks);
}

// --- Chat Logic ---
function loadChat(pid) {
    const chatContainer = document.getElementById("chatContainer");
    if (!chatContainer) return;

    // Query chat (biasanya chat membutuhkan index untuk orderBy timestamp desc)
    // Jika error, hapus orderBy sementara.
    const q = query(
        collection(db, "projects", pid, "messages"), 
        orderBy("timestamp", "desc"), 
        limit(50)
    );

    onSnapshot(q, (snapshot) => {
        chatContainer.innerHTML = "";
        
        if (snapshot.empty) {
            chatContainer.innerHTML = '<div class="text-center text-muted small mt-5">Belum ada pesan. Mulailah diskusi!</div>';
            return;
        }

        snapshot.forEach((doc) => {
            const msg = doc.data();
            const isMe = msg.userId === currentUid;
            const time = msg.timestamp ? new Date(msg.timestamp.toDate()).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}) : '...';

            const msgDiv = document.createElement("div");
            msgDiv.className = `message-bubble ${isMe ? 'message-own' : 'message-other'}`;
            msgDiv.innerHTML = `
                ${!isMe ? `<div class="fw-bold small text-primary mb-1">${msg.userName}</div>` : ''}
                <div>${msg.text}</div>
                <div class="text-end" style="font-size: 0.7rem; opacity: 0.7;">${time}</div>
            `;
            chatContainer.appendChild(msgDiv);
        });
    }, (error) => {
        console.log("Chat Error (mungkin butuh index):", error);
    });

    const btnSend = document.getElementById("btnSendChat");
    const inputChat = document.getElementById("chatInput");

    // Reset listener
    const newBtnSend = btnSend.cloneNode(true);
    btnSend.parentNode.replaceChild(newBtnSend, btnSend);

    newBtnSend.addEventListener("click", async () => {
        const text = inputChat.value.trim();
        if (!text) return;

        try {
            await addDoc(collection(db, "projects", pid, "messages"), {
                text: text,
                userId: currentUid,
                userName: currentUserName,
                timestamp: serverTimestamp()
            });
            inputChat.value = ""; 
        } catch (error) {
            console.error("Gagal kirim pesan:", error);
        }
    });
    
    inputChat.addEventListener("keypress", (e) => {
        if (e.key === "Enter") newBtnSend.click();
    });
}

async function loadMembers(project) {
    const list = document.getElementById("memberList");
    if (!list) return;
    list.innerHTML = "";
    for (let uid of project.members) {
        const u = (await getDoc(doc(db, "users", uid))).data();
        if (u) list.innerHTML += `<li class="mb-2 d-flex align-items-center"><i class="bi bi-person-circle fs-5 me-2 text-secondary"></i> <span>${u.name}</span></li>`;
    }
}

onAuthStateChanged(auth, async (user) => {
    if (!user) return window.location.href = "login.html";
    currentUid = user.uid;
    
    if (!projectId) return window.location.href = "myproject.html";

    const pSnap = await getDoc(doc(db, "projects", projectId));
    if (!pSnap.exists()) return window.location.href = "myproject.html";
    
    document.getElementById("projectName").innerText = pSnap.data().name;
    loadMembers(pSnap.data());
    
    // Load Data
    loadTasks(projectId);
    loadProfile();
    loadChat(projectId);

    const btnAdd = document.getElementById("addTask");
    if (btnAdd) {
        btnAdd.onclick = async () => {
            const input = document.getElementById("newTask");
            if (!input.value.trim()) return;
            await addDoc(collection(db, "projects", projectId, "tasks"), {
                title: input.value, status: "todo", createdAt: serverTimestamp(), userId: user.uid
            });
            await logActivity(currentUid, currentUserName, `Tugas baru: "${input.value}"`, "task");
            input.value = "";
            loadTasks(projectId);
        };
    }
});