import {
    fetchAllScoresForAdmin,
    deleteScoreForAdmin,
    deleteScoresForAdmin,
    fetchPendingProfilesForAdmin,
    fetchRegistrationGroupsForAdmin,
    fetchQuestionBank,
    getCurrentSessionProfile,
    getSupabaseStatus,
    isSupabaseConfigured,
    signInWithEmail,
    signOutUser,
    createRegistrationGroup,
    updateRegistrationGroupActive,
    moveProfilesToRegistrationGroup,
    setUserAdmin,
} from "./supabase-client.js";
import { buildCategoryMap, getImageUrl, loadCategories } from "./category-config.js";

let categoryList = [];
let CATEGORIES = {};
let currentAdminCategory = "";
let currentAdminTab = "home";
let currentAdminProfile = null;
let questions = [];
let editingId = null;
let cachedProfiles = [];
let cachedGroups = [];
let profilesPage = 1;
const profilesPageSize = 20;
const selectedScoreIds = new Set();
let visibleScoreIds = [];
const selectedProfileIds = new Set();
let visibleProfileIds = [];

document.addEventListener("DOMContentLoaded", async () => {
    await initializeCategories();
    setupAdminEvents();
    updateSetupStatus();
    await restoreAdminSession();
    await switchAdminTab("home");
});

async function initializeCategories() {
    categoryList = await loadCategories();
    CATEGORIES = buildCategoryMap(categoryList);
    if (categoryList[0]?.id) {
        currentAdminCategory = categoryList[0].id;
    }
    populateCategorySelect();
}

function populateCategorySelect() {
    const select = document.getElementById("admin-category-select");
    const scoreFilter = document.getElementById("filter-score-category");
    if (!select) return;
    select.innerHTML = "";
    categoryList.forEach((category) => {
        const option = document.createElement("option");
        option.value = category.id;
        option.textContent = category.name;
        select.appendChild(option);
    });
    select.value = currentAdminCategory;

    if (scoreFilter) {
        scoreFilter.innerHTML = '<option value="all">Semua Bidang</option>';
        categoryList.forEach((category) => {
            const option = document.createElement("option");
            option.value = category.id;
            option.textContent = category.shortName || category.name;
            scoreFilter.appendChild(option);
        });
    }
}

async function restoreAdminSession() {
    if (!isSupabaseConfigured()) {
        showAuthError("Supabase belum dikonfigurasi. Isi public/config/supabase.config.js.");
        return;
    }

    try {
        const profile = await getCurrentSessionProfile();
        if (!profile) return;
        if (!profile.is_admin) {
            showAuthError("Akun ini bukan admin. Set kolom is_admin = true di tabel profiles.");
            await signOutUser().catch(() => {});
            return;
        }
        currentAdminProfile = profile;
        unlockAdmin();
    } catch (e) {
        console.error("Gagal memulihkan sesi admin:", e);
        showAuthError("Gagal memeriksa sesi admin.");
    }
}

function setupAdminEvents() {
    document.getElementById("search-input")?.addEventListener("input", renderTable);
    document.getElementById("filter-level")?.addEventListener("change", renderTable);
    document.getElementById("filter-year")?.addEventListener("change", renderTable);
    document.getElementById("filter-answer")?.addEventListener("change", renderTable);
    document.getElementById("search-score-input")?.addEventListener("input", () => renderScoresTable());
    document.getElementById("filter-score-category")?.addEventListener("change", () => renderScoresTable());
    document.getElementById("registration-group-form")?.addEventListener("submit", handleRegistrationGroupSubmit);
    document.getElementById("select-all-scores")?.addEventListener("change", (event) => toggleAllScores(event.target.checked));
    document.getElementById("select-all-profiles")?.addEventListener("change", (event) => toggleAllProfiles(event.target.checked));
    document.getElementById("move-selected-profiles")?.addEventListener("click", moveSelectedProfiles);
}

function updateSetupStatus() {
    const supabaseStatus = document.getElementById("setup-supabase-status");
    const adminStatus = document.getElementById("setup-admin-status");
    const status = getSupabaseStatus();
    if (supabaseStatus) {
        supabaseStatus.textContent = status.message;
        supabaseStatus.style.color = status.ready ? "#15803d" : "#b45309";
    }
    if (adminStatus) {
        adminStatus.textContent = currentAdminProfile
            ? `${currentAdminProfile.name} (${currentAdminProfile.email})`
            : "Belum login";
    }
}

function unlockAdmin() {
    document.getElementById("auth-overlay")?.classList.add("hidden");
    updateSetupStatus();
    if (currentAdminTab === "scores") {
        renderScoresTable();
    }
}

function showAuthError(message) {
    const errorMsg = document.getElementById("auth-error-msg");
    if (!errorMsg) return;
    errorMsg.textContent = message;
    errorMsg.style.display = "block";
}

async function handleAuthSubmit(e) {
    e.preventDefault();
    const email = document.getElementById("auth-email-input").value.trim();
    const password = document.getElementById("auth-password-input").value;
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const errorMsg = document.getElementById("auth-error-msg");

    submitBtn.disabled = true;
    submitBtn.textContent = "Memuat...";
    errorMsg.style.display = "none";

    try {
        await signInWithEmail(email, password);
        const profile = await getCurrentSessionProfile();
        if (!profile?.is_admin) {
            await signOutUser().catch(() => {});
            throw new Error("Akun ini belum diberi hak admin.");
        }
        currentAdminProfile = profile;
        document.getElementById("auth-password-input").value = "";
        unlockAdmin();
        showToast("🔓 Login admin berhasil.");
    } catch (err) {
        showAuthError(err.message || "Login admin gagal.");
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Masuk ke Admin";
    }
}

async function logoutAdmin() {
    try {
        await signOutUser();
    } catch (err) {
        console.error("Gagal logout admin:", err);
    }
    currentAdminProfile = null;
    updateSetupStatus();
    document.getElementById("auth-overlay")?.classList.remove("hidden");
    const passwordInput = document.getElementById("auth-password-input");
    if (passwordInput) passwordInput.value = "";
    showToast("🔒 Anda telah logout dari admin.");
}

async function switchAdminTab(tab) {
    currentAdminTab = tab;
    ["home", "soal", "setup", "scores", "users"].forEach((t) => {
        const btn = document.getElementById("tab-btn-" + t);
        if (btn) btn.classList.toggle("active", t === tab);
    });

    const panelHome = document.getElementById("tab-panel-home");
    const panelSoal = document.getElementById("tab-panel-soal");
    const panelSetup = document.getElementById("tab-panel-setup");
    const panelScores = document.getElementById("tab-panel-scores");
    const panelUsers = document.getElementById("tab-panel-users");
    if (panelHome) panelHome.style.display = tab === "home" ? "" : "none";
    if (panelSoal) panelSoal.style.display = tab === "soal" ? "" : "none";
    if (panelSetup) panelSetup.style.display = tab === "setup" ? "" : "none";
    if (panelScores) panelScores.style.display = tab === "scores" ? "" : "none";
    if (panelUsers) panelUsers.style.display = tab === "users" ? "" : "none";

    const categoryWrap = document.querySelector("#admin-category-select")?.parentElement;
    const statsWrap = document.querySelector(".stats-summary");
    const toolbar = document.querySelector(".toolbar-card");
    const showQuestionControls = tab === "soal";
    if (categoryWrap) categoryWrap.style.display = showQuestionControls ? "" : "none";
    if (statsWrap) statsWrap.style.display = showQuestionControls ? "" : "none";
    if (toolbar) toolbar.style.display = showQuestionControls ? "" : "none";

    if (tab === "setup") {
        updateSetupStatus();
    } else if (tab === "scores") {
        await renderScoresTable();
    } else if (tab === "users") {
        await renderRegistrationGroups();
        await renderProfilesTable();
    }
}

async function renderRegistrationGroups() {
    const tbody = document.getElementById("registration-groups-tbody");
    const emptyState = document.getElementById("empty-registration-groups-state");
    if (!tbody || !currentAdminProfile?.is_admin) return;
    try {
        const [groups, profiles] = await Promise.all([
            fetchRegistrationGroupsForAdmin(),
            fetchPendingProfilesForAdmin(),
        ]);
        cachedGroups = groups;
        cachedProfiles = profiles;
        profilesPage = 1;
        selectedProfileIds.clear();
        populateProfileGroupSelect(groups);
        const countByGroup = profiles.reduce((counts, profile) => {
            const key = (profile.group_name || "").trim().toLowerCase();
            if (key) counts[key] = (counts[key] || 0) + 1;
            return counts;
        }, {});
        tbody.innerHTML = "";
        if (!groups.length) {
            tbody.style.display = "none";
            emptyState.style.display = "block";
            return;
        }
        tbody.style.display = "";
        emptyState.style.display = "none";
        groups.forEach((group) => {
            const tr = document.createElement("tr");
            const count = countByGroup[(group.name || "").trim().toLowerCase()] || 0;
            const members = profiles
                .filter((profile) => (profile.group_name || "").trim().toLowerCase() === (group.name || "").trim().toLowerCase())
                .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
            const memberList = members.length
                ? `<details class="group-members-details"><summary>Lihat ${members.length} user</summary><div class="group-members-list">${members.map((member) => `<div><strong>${escapeHtml(member.name || "—")}</strong><span>${escapeHtml(member.email || "—")}</span></div>`).join("")}</div></details>`
                : '<span class="muted-text">Belum ada user</span>';
            tr.innerHTML = `<td><strong>${escapeHtml(group.name)}</strong></td>
                <td>${count} user</td>
                <td>${group.active ? '<span style="color:#15803d;font-weight:700;">Aktif</span>' : '<span style="color:#b91c1c;font-weight:700;">Nonaktif</span>'}</td>
                <td>${memberList}<button class="btn ${group.active ? "btn-danger" : "btn-success"}" data-action="toggle">${group.active ? "Nonaktifkan Grup" : "Aktifkan Grup"}</button></td>`;
            tr.querySelector('[data-action="toggle"]').addEventListener("click", async () => {
                const action = group.active ? "menonaktifkan" : "mengaktifkan";
                if (!confirm(`Yakin ingin ${action} grup "${group.name}"?\n\nPerubahan ini berlaku untuk semua user dalam grup.`)) return;
                try {
                    await updateRegistrationGroupActive(group.id, !group.active);
                    showToast(group.active ? "⛔ Grup dinonaktifkan." : "✅ Grup diaktifkan.");
                    await renderRegistrationGroups();
                    await renderProfilesTable();
                } catch (error) {
                    showToast(`Gagal mengubah grup: ${error.message}`);
                }
            });
            tbody.appendChild(tr);
        });
    } catch (error) {
        tbody.innerHTML = `<tr><td colspan="4">Gagal memuat grup: ${escapeHtml(error.message)}</td></tr>`;
    }
}

async function handleRegistrationGroupSubmit(event) {
    event.preventDefault();
    const nameInput = document.getElementById("registration-group-name");
    const button = event.target.querySelector('button[type="submit"]');
    const name = nameInput.value.trim();
    if (name.length < 2) {
        showToast("Nama grup minimal 2 karakter.");
        return;
    }
    button.disabled = true;
    try {
        await createRegistrationGroup(name);
        event.target.reset();
        showToast("✅ Grup pendaftaran berhasil ditambahkan.");
        await renderRegistrationGroups();
    } catch (error) {
        showToast(`Gagal menambahkan grup: ${error.message}`);
    } finally {
        button.disabled = false;
    }
}

async function renderProfilesTable() {
    const tbody = document.getElementById("profiles-tbody");
    const emptyState = document.getElementById("empty-profiles-state");
    if (!tbody || !currentAdminProfile?.is_admin) return;
    try {
        const profiles = cachedProfiles.length ? cachedProfiles : await fetchPendingProfilesForAdmin();
        const groups = cachedGroups.length ? cachedGroups : await fetchRegistrationGroupsForAdmin();
        const activeByGroup = groups.reduce((statuses, group) => {
            statuses[group.name.trim().toLowerCase()] = group.active;
            return statuses;
        }, {});
        tbody.innerHTML = "";
        if (!profiles.length) {
            visibleProfileIds = [];
            updateProfileSelectionUI();
            tbody.style.display = "none";
            emptyState.style.display = "block";
            renderProfilesPagination(0, 1);
            return;
        }
        tbody.style.display = "";
        emptyState.style.display = "none";
        const totalPages = Math.max(1, Math.ceil(profiles.length / profilesPageSize));
        profilesPage = Math.min(profilesPage, totalPages);
        const pageProfiles = profiles.slice((profilesPage - 1) * profilesPageSize, profilesPage * profilesPageSize);
        visibleProfileIds = pageProfiles.filter((profile) => !profile.is_admin).map((profile) => profile.id);
        pageProfiles.forEach((profile) => {
            const tr = document.createElement("tr");
            const created = profile.created_at ? new Date(profile.created_at).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) : "—";
            const isSelf = profile.id === currentAdminProfile.id;
            const actions = profile.is_admin
                ? `<span style="color:#64748b;font-size:.85rem;">Admin</span>${isSelf ? "" : ` <button type="button" class="btn-admin-toggle" data-profile-id="${escapeHtml(String(profile.id))}" data-make-admin="0">Turunkan</button>`}`
                : `<button type="button" class="btn-admin-toggle" data-profile-id="${escapeHtml(String(profile.id))}" data-make-admin="1">Jadikan admin</button>`;
            const groupStatus = profile.is_admin || activeByGroup[(profile.group_name || "").trim().toLowerCase()] === true;
            tr.innerHTML = `<td>${profile.is_admin ? "" : `<input type="checkbox" class="profile-checkbox" data-profile-id="${escapeHtml(String(profile.id))}" ${selectedProfileIds.has(profile.id) ? "checked" : ""} />`}</td>
                <td><strong>${escapeHtml(profile.name || "—")}</strong></td>
                <td>${escapeHtml(profile.email || "—")}</td>
                <td>${escapeHtml(profile.group_name || "—")}</td>
                <td style="font-weight:700;color:${groupStatus ? "#15803d" : "#b91c1c"};">${groupStatus ? "Aktif" : "Grup Nonaktif"}</td>
                <td style="font-size:.85rem;">${created}</td><td>${actions}</td>`;
            tr.querySelector(".btn-admin-toggle")?.addEventListener("click", async (event) => {
                const makeAdmin = event.target.dataset.makeAdmin === "1";
                const label = makeAdmin ? "menjadikan" : "menurunkan hak admin";
                if (!confirm(`Yakin ${label} ${profile.name || profile.email}?`)) return;
                event.target.disabled = true;
                try {
                    await setUserAdmin(profile.id, makeAdmin);
                    cachedProfiles = [];
                    await renderRegistrationGroups();
                    await renderProfilesTable();
                } catch (error) {
                    alert(`Gagal: ${error.message}`);
                    event.target.disabled = false;
                }
            });
            tr.querySelector(".profile-checkbox")?.addEventListener("change", (event) => {
                if (event.target.checked) selectedProfileIds.add(profile.id);
                else selectedProfileIds.delete(profile.id);
                updateProfileSelectionUI();
            });
            tbody.appendChild(tr);
        });
        updateProfileSelectionUI();
        renderProfilesPagination(profiles.length, totalPages);
    } catch (error) {
        tbody.innerHTML = `<tr><td colspan="7">Gagal memuat pendaftar: ${escapeHtml(error.message)}</td></tr>`;
    }
}

function populateProfileGroupSelect(groups) {
    const select = document.getElementById("profile-target-group");
    if (!select) return;
    select.innerHTML = '<option value="">Pilih grup tujuan...</option>';
    groups.forEach((group) => {
        const option = document.createElement("option");
        option.value = group.id;
        option.textContent = `${group.name}${group.active ? "" : " (Nonaktif)"}`;
        select.appendChild(option);
    });
}

function updateProfileSelectionUI() {
    const selectAll = document.getElementById("select-all-profiles");
    const button = document.getElementById("move-selected-profiles");
    const count = selectedProfileIds.size;
    if (selectAll) {
        selectAll.checked = visibleProfileIds.length > 0 && visibleProfileIds.every((id) => selectedProfileIds.has(id));
        selectAll.indeterminate = visibleProfileIds.some((id) => selectedProfileIds.has(id)) && !selectAll.checked;
    }
    if (button) {
        button.disabled = count === 0;
        button.textContent = count ? `👥 Pindahkan ${count} User` : "👥 Pindahkan User Terpilih";
    }
}

function toggleAllProfiles(checked) {
    visibleProfileIds.forEach((id) => {
        if (checked) selectedProfileIds.add(id);
        else selectedProfileIds.delete(id);
    });
    document.querySelectorAll(".profile-checkbox").forEach((checkbox) => {
        checkbox.checked = checked;
    });
    updateProfileSelectionUI();
}

async function moveSelectedProfiles() {
    const groupId = document.getElementById("profile-target-group")?.value;
    const ids = Array.from(selectedProfileIds);
    const group = cachedGroups.find((item) => item.id === groupId);
    if (!ids.length || !group) {
        showToast("Pilih user dan grup tujuan terlebih dahulu.");
        return;
    }
    if (!confirm(`Pindahkan ${ids.length} user ke grup "${group.name}"?`)) return;
    try {
        const changedCount = await moveProfilesToRegistrationGroup(ids, groupId);
        selectedProfileIds.clear();
        showToast(`✅ ${changedCount || ids.length} user berhasil dipindahkan.`);
        await renderRegistrationGroups();
        await renderProfilesTable();
    } catch (error) {
        showToast(`Gagal memindahkan user: ${error.message}`);
    }
}

function renderProfilesPagination(totalProfiles, totalPages) {
    const pagination = document.getElementById("profiles-pagination");
    if (!pagination) return;
    pagination.innerHTML = `<span>Menampilkan ${totalProfiles ? ((profilesPage - 1) * profilesPageSize + 1) : 0}–${Math.min(profilesPage * profilesPageSize, totalProfiles)} dari ${totalProfiles} user</span>
        <button class="btn btn-secondary" ${profilesPage <= 1 ? "disabled" : ""} data-page="prev">← Sebelumnya</button>
        <strong>Halaman ${profilesPage} / ${totalPages}</strong>
        <button class="btn btn-secondary" ${profilesPage >= totalPages ? "disabled" : ""} data-page="next">Berikutnya →</button>`;
    pagination.querySelector('[data-page="prev"]')?.addEventListener("click", async () => {
        profilesPage -= 1;
        await renderProfilesTable();
    });
    pagination.querySelector('[data-page="next"]')?.addEventListener("click", async () => {
        profilesPage += 1;
        await renderProfilesTable();
    });
}

async function switchAdminCategory(catId) {
    if (!CATEGORIES[catId]) return;
    currentAdminCategory = catId;
    document.getElementById("admin-category-select").value = catId;
    await loadQuestionsForCategory(catId);
    populateYearFilter();
    renderTable();
    updateStats();
}

async function loadQuestionsForCategory(catId) {
    try {
        questions = normalizeQuestions(await fetchQuestionBank(catId));
    } catch (err) {
        console.warn(`Bank soal ${catId} belum tersedia:`, err);
        questions = [];
    }
}

function normalizeQuestions(loadedQuestions) {
    return loadedQuestions.map((q, idx) => ({
        id: q.id || idx + 1,
        level: q.level || "shokyu",
        year: q.year ? Number(q.year) : null,
        variant: q.variant || null,
        question: q.question || "",
        reading: q.reading || "",
        translation: q.translation || q.explanation || "",
        image: q.image || "",
        type: q.type || "truefalse",
        choices: q.choices || null,
        answer: q.answer || "○",
        explanation: q.explanation || "",
    }));
}








function updateStats() {
    const total = questions.length;
    const countTrue = questions.filter((q) => q.answer === "○").length;
    const countFalse = questions.filter((q) => q.answer === "×").length;
    document.getElementById("stat-total").textContent = total;
    document.getElementById("stat-true").textContent = countTrue;
    document.getElementById("stat-false").textContent = countFalse;
}

function renderTable() {
    const tbody = document.getElementById("questions-tbody");
    const emptyState = document.getElementById("empty-state");
    if (!tbody) return;

    const searchVal = (document.getElementById("search-input")?.value || "").toLowerCase().trim();
    const filterLevel = document.getElementById("filter-level")?.value || "all";
    const filterYear = document.getElementById("filter-year")?.value || "all";
    const filterAnswer = document.getElementById("filter-answer")?.value || "all";

    const filtered = questions.filter((q) => {
        if (filterLevel !== "all" && (q.level || "shokyu") !== filterLevel) return false;
        if (filterYear !== "all" && questionSetKey(q) !== filterYear) return false;
        if (filterAnswer !== "all" && q.answer !== filterAnswer) return false;
        if (searchVal) {
            return String(q.id).includes(searchVal) ||
                (q.question || "").toLowerCase().includes(searchVal) ||
                (q.reading || "").toLowerCase().includes(searchVal) ||
                (q.translation || "").toLowerCase().includes(searchVal) ||
                (q.explanation || "").toLowerCase().includes(searchVal) ||
                String(q.year || "").includes(searchVal);
        }
        return true;
    });

    tbody.innerHTML = "";
    if (filtered.length === 0) {
        tbody.style.display = "none";
        emptyState.style.display = "block";
        return;
    }

    tbody.style.display = "";
    emptyState.style.display = "none";
    filtered.forEach((q) => {
        const tr = document.createElement("tr");
        const isTrue = q.answer === "○";
        const answerBadge = q.type === "choice"
            ? `<span class="badge-answer true">${["①", "②", "③", "④"][Number(q.answer) - 1] || q.answer} ${escapeHtml(q.choices?.[Number(q.answer) - 1]?.text || "")}</span>`
            : isTrue ? '<span class="badge-answer true">○ BENAR</span>' : '<span class="badge-answer false">✕ SALAH</span>';
        const choicesText = q.type === "choice" && q.choices
            ? `<div class="explanation-subtext"><strong>Pilihan:</strong> ${q.choices.map((c, i) => `${["①", "②", "③", "④"][i]} ${escapeHtml(c.text)}`).join(" / ")}</div>`
            : "";
        tr.innerHTML = `
            <td class="td-id">#${q.id}</td>
            <td><div class="td-question">${escapeHtml(q.question)}</div>${q.image ? `<div class="table-img-badge"><img class="table-img-thumb" src="${escapeHtml(q.image)}" alt="thumb" onerror="this.style.display='none'" /> 🖼️ Gambar</div>` : ""}${q.reading ? `<div class="reading-subtext">${escapeHtml(q.reading)}</div>` : ""}${q.translation ? `<div class="explanation-subtext"><strong>Terjemahan:</strong> ${escapeHtml(q.translation)}</div>` : ""}${choicesText}${q.explanation ? `<div class="explanation-subtext"><strong>Alasan:</strong> ${escapeHtml(q.explanation)}</div>` : ""}</td>
            <td>${q.level === "senmonkyu" ? '<span style="display:inline-block;padding:3px 8px;border-radius:6px;background:#fef3c7;color:#92400e;font-weight:700;font-size:0.78rem;margin-bottom:4px;">⭐ 専門級</span>' : '<span style="display:inline-block;padding:3px 8px;border-radius:6px;background:#e0e7ff;color:#3730a3;font-weight:700;font-size:0.78rem;margin-bottom:4px;">🔰 初級</span>'}<div style="margin-top:6px;"><span style="display:inline-block;padding:2px 8px;border-radius:6px;background:#f1f5f9;color:#475569;font-weight:600;font-size:0.78rem;">📅 ${questionSetKey(q) || "Tahun ?"}</span></div></td>
            <td>${answerBadge}</td>
            <td><span style="color:#64748b;font-size:0.82rem;">Read-only</span></td>`;
        tbody.appendChild(tr);
    });
}

function handleImageInputManual(val) {
    const previewWrap = document.getElementById("form-image-preview-wrap");
    const previewImg = document.getElementById("form-image-preview");
    if (val && val.trim() !== "") {
        previewImg.src = val.trim();
        previewWrap.style.display = "inline-block";
    } else {
        previewImg.src = "";
        previewWrap.style.display = "none";
    }
}

function handleImageFileUpload(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function (loadEvent) {
        document.getElementById("form-image").value = loadEvent.target.result;
        handleImageInputManual(loadEvent.target.result);
        showToast("🖼️ Gambar berhasil dimuat.");
    };
    reader.readAsDataURL(file);
    event.target.value = "";
}

function clearFormImage() {
    document.getElementById("form-image").value = "";
    handleImageInputManual("");
}



function closeModal() {
    document.getElementById("modal-form").classList.remove("open");
}



function getNextId() {
    if (questions.length === 0) return 1;
    return Math.max(...questions.map((q) => q.id || 0)) + 1;
}

function exportQuestionsJSON() {
    const cat = CATEGORIES[currentAdminCategory];
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(questions, null, 2));
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", cat.downloadName);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    showToast(`💾 File ${cat.downloadName} berhasil diunduh.`);
}



function questionSetKey(q) {
    if (!q.year) return null;
    return q.variant ? `${q.year}-${q.variant}` : String(q.year);
}

function compareSetKeys(a, b) {
    const [yearA, variantA = ""] = a.split("-");
    const [yearB, variantB = ""] = b.split("-");
    if (Number(yearA) !== Number(yearB)) return Number(yearB) - Number(yearA);
    return variantA.localeCompare(variantB, undefined, { numeric: true });
}

function populateYearFilter() {
    const filterYear = document.getElementById("filter-year");
    if (!filterYear) return;
    const currentSelected = filterYear.value;
    const yearsSet = new Set();
    questions.forEach((q) => {
        const key = questionSetKey(q);
        if (key) yearsSet.add(key);
    });
    const sortedYears = Array.from(yearsSet).sort(compareSetKeys);
    filterYear.innerHTML = '<option value="all">Semua Tahun</option>';
    sortedYears.forEach((yr) => {
        const opt = document.createElement("option");
        opt.value = yr;
        opt.textContent = `Tahun ${yr}`;
        if (yr === currentSelected) opt.selected = true;
        filterYear.appendChild(opt);
    });
}

async function renderScoresTable() {
    const tbody = document.getElementById("scores-tbody");
    const emptyState = document.getElementById("empty-scores-state");
    if (!tbody) return;
    if (!currentAdminProfile?.is_admin) {
        tbody.innerHTML = "";
        tbody.style.display = "none";
        emptyState.style.display = "block";
        emptyState.querySelector("h3").textContent = "Login admin diperlukan";
        emptyState.querySelector("p").textContent = "Masuk dengan akun Supabase admin untuk melihat riwayat skor.";
        return;
    }

    const searchVal = (document.getElementById("search-score-input")?.value || "").toLowerCase().trim();
    const filterCat = document.getElementById("filter-score-category")?.value || "all";

    try {
        const allScores = await fetchAllScoresForAdmin();
        const filtered = allScores.filter((r) => {
            if (filterCat !== "all" && r.category !== filterCat) return false;
            if (searchVal) {
                return (r.username || "").toLowerCase().includes(searchVal) || (r.name || "").toLowerCase().includes(searchVal);
            }
            return true;
        });
        visibleScoreIds = filtered.map((score) => score.id);

        tbody.innerHTML = "";
        if (filtered.length === 0) {
            visibleScoreIds = [];
            updateScoreSelectionUI();
            tbody.style.display = "none";
            emptyState.style.display = "block";
            emptyState.querySelector("h3").textContent = "Belum ada riwayat skor";
            emptyState.querySelector("p").textContent = "Skor akan muncul di sini setelah user menyelesaikan kuis.";
            return;
        }

        tbody.style.display = "";
        emptyState.style.display = "none";
        filtered.forEach((r, idx) => {
            const levelText = r.level === "shokyu" ? "🔰 初級" : "⭐ 専門級";
            const yearText = r.year === "all" ? "Semua Tahun" : r.year;
            const catName = r.category_name || r.category || "—";
            const time = r.timestamp ? new Date(r.timestamp).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" }) : "—";
            const pct = Number(r.percentage) || 0;
            let scoreColor = "#dc2626";
            if (pct >= 75) scoreColor = "#16a34a";
            else if (pct >= 60) scoreColor = "#f59e0b";
            const tr = document.createElement("tr");
            tr.innerHTML = `
                <td class="td-id"><input type="checkbox" class="score-checkbox" data-score-id="${escapeHtml(String(r.id))}" ${selectedScoreIds.has(r.id) ? "checked" : ""} /> #${idx + 1}</td>
                <td><div style="font-weight:700;color:#1e40af;">${escapeHtml(r.username || "—")}</div><div style="font-size:0.82rem;color:#64748b;">${escapeHtml(r.name || "")}</div></td>
                <td><div style="font-size:0.85rem;">${escapeHtml(catName)}</div><div style="font-size:0.78rem;color:#64748b;margin-top:2px;">${levelText} • ${escapeHtml(String(yearText))}</div></td>
                <td><div style="font-weight:800;font-size:1.2rem;color:${scoreColor};">${pct}%</div></td>
                <td><div style="font-size:0.85rem;">✅ ${r.correct} / ${r.total}</div><div style="font-size:0.78rem;color:#64748b;">❌ ${r.wrong} salah</div></td>
                <td><div style="font-size:0.85rem;">${time}</div><button class="btn btn-danger score-delete-button" type="button">Hapus</button></td>`;
            tr.querySelector(".score-checkbox").addEventListener("change", (event) => {
                if (event.target.checked) selectedScoreIds.add(r.id);
                else selectedScoreIds.delete(r.id);
                updateScoreSelectionUI();
            });
            tr.querySelector(".score-delete-button").addEventListener("click", () => deleteSingleScore(r));
            tbody.appendChild(tr);
        });
        updateScoreSelectionUI();
    } catch (err) {
        tbody.innerHTML = "";
        tbody.style.display = "none";
        emptyState.style.display = "block";
        emptyState.querySelector("h3").textContent = "Gagal memuat skor";
        emptyState.querySelector("p").textContent = err.message || "Periksa RLS dan konfigurasi Supabase.";
    }
}

function updateScoreSelectionUI() {
    const count = selectedScoreIds.size;
    const button = document.getElementById("delete-selected-scores");
    const selectAll = document.getElementById("select-all-scores");
    if (button) {
        button.disabled = count === 0;
        button.textContent = count ? `🗑️ Hapus Terpilih (${count})` : "🗑️ Hapus Terpilih";
    }
    if (selectAll) {
        selectAll.checked = visibleScoreIds.length > 0 && visibleScoreIds.every((id) => selectedScoreIds.has(id));
        selectAll.indeterminate = visibleScoreIds.some((id) => selectedScoreIds.has(id)) && !selectAll.checked;
    }
}

function toggleAllScores(checked) {
    visibleScoreIds.forEach((id) => {
        if (checked) selectedScoreIds.add(id);
        else selectedScoreIds.delete(id);
    });
    document.querySelectorAll(".score-checkbox").forEach((checkbox) => {
        checkbox.checked = checked;
    });
    updateScoreSelectionUI();
}

async function deleteSingleScore(score) {
    if (!confirm(`Hapus skor ${score.username || score.name || "user ini"} sebesar ${score.percentage || 0}%?`)) return;
    try {
        await deleteScoreForAdmin(score.id);
        selectedScoreIds.delete(score.id);
        showToast("🗑️ Skor berhasil dihapus.");
        await renderScoresTable();
    } catch (error) {
        showToast(`Gagal menghapus skor: ${error.message}`);
    }
}

async function deleteSelectedScores() {
    const ids = Array.from(selectedScoreIds);
    if (!ids.length) return;
    if (!confirm(`Hapus ${ids.length} skor yang dipilih? Tindakan ini tidak dapat dibatalkan.`)) return;
    try {
        await deleteScoresForAdmin(ids);
        selectedScoreIds.clear();
        showToast(`🗑️ ${ids.length} skor berhasil dihapus.`);
        await renderScoresTable();
    } catch (error) {
        showToast(`Gagal menghapus skor: ${error.message}`);
    }
}

function showToast(message) {
    const toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    setTimeout(() => toast.classList.remove("show"), 3000);
}

function escapeHtml(text) {
    if (!text) return "";
    const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" };
    return text.replace(/[&<>"']/g, (m) => map[m]);
}


window.handleAuthSubmit = handleAuthSubmit;
window.logoutAdmin = logoutAdmin;
window.switchAdminTab = switchAdminTab;
window.switchAdminCategory = switchAdminCategory;
window.handleImageInputManual = handleImageInputManual;
window.handleImageFileUpload = handleImageFileUpload;
window.clearFormImage = clearFormImage;
window.closeModal = closeModal;
window.exportQuestionsJSON = exportQuestionsJSON;
window.deleteSelectedScores = deleteSelectedScores;
