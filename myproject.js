import { auth, db } from "./firebase-config.js";
import {
  collection, addDoc, serverTimestamp,
  query, where, getDocs, updateDoc, doc, arrayUnion, getDoc
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import {
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
// 1. Import logActivity
import { logActivity } from "./activity.js";

let currentUserName = "User";

function generateProjectCode() {
    return Math.random().toString(36).substring(2, 8).toUpperCase();
}

async function loadProjects(uid) {
    const q = query(collection(db, "projects"), where("members", "array-contains", uid));
    const result = await getDocs(q);

    const list = document.getElementById("projectList");
    if (!list) return;

    list.innerHTML = "";

    result.forEach(docRef => {
        let project = docRef.data();
        list.innerHTML += `
            <div class="card p-3 mt-3 project-card" 
                 style="cursor:pointer" 
                 data-id="${docRef.id}">
                <h5>${project.name}</h5>
                <p>${project.description || "No description"}</p>
                <small>Code: <b>${project.projectCode}</b></small>
            </div>
        `;
    });
    
    attachProjectCardListeners();
}

function attachProjectCardListeners() {
    const cards = document.querySelectorAll(".project-card");
    cards.forEach(card => {
        card.addEventListener("click", () => {
            const id = card.getAttribute("data-id");
            localStorage.setItem("currentProjectId", id);
            window.location.href = "project.html";
        });
    });
}

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.href = "login.html";
        return;
    }

    // Ambil nama user untuk logging
    const userSnap = await getDoc(doc(db, "users", user.uid));
    if(userSnap.exists()) currentUserName = userSnap.data().name || "User";

    const btnCreate = document.getElementById("btnCreateProject");
    const btnJoin = document.getElementById("btnJoinProject");

    if (btnCreate) {
        btnCreate.addEventListener("click", async () => {
            let name = document.getElementById("projectName").value;
            let desc = document.getElementById("projectDesc").value;

            if (!name) return alert("Project name is required");

            try {
                let code = generateProjectCode();

                await addDoc(collection(db, "projects"), {
                    name: name,
                    description: desc,
                    ownerId: user.uid,
                    members: [user.uid],
                    projectCode: code,
                    createdAt: serverTimestamp()
                });

                // 2. LOG ACTIVITY: Buat Proyek
                await logActivity(user.uid, currentUserName, `Membuat proyek baru: "${name}"`, "project");

                alert("Project created!");
                location.reload();
            } catch (err) {
                console.error(err);
                alert("Project creation failed.");
            }
        });
    }

    if (btnJoin) {
        btnJoin.addEventListener("click", async () => {
            const code = document.getElementById("joinCode").value.trim();
            if (!code) return alert("Enter project code");

            try {
                const q = query(collection(db, "projects"), where("projectCode", "==", code));
                const snap = await getDocs(q);

                if (snap.empty) {
                    return alert("Project not found");
                }

                snap.forEach(async (docRef) => {
                    const project = docRef.data();

                    if (project.members.includes(user.uid)) {
                        return alert("You already joined this project!");
                    }

                    await updateDoc(doc(db, "projects", docRef.id), {
                        members: arrayUnion(user.uid)
                    });

                    // 3. LOG ACTIVITY: Join Proyek
                    await logActivity(user.uid, currentUserName, `Bergabung ke proyek: "${project.name}"`, "project");

                    alert("Successfully joined the project!");
                    location.reload();
                });

            } catch (err) {
                console.error(err);
                alert("Join failed");
            }
        });
    }
    
    loadProjects(user.uid);
});