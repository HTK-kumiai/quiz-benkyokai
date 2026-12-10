import {
    fetchOwnScores,
    fetchAdminProfiles,
    createAttendanceSession,
    fetchLatestAttendanceSession,
    upsertAttendanceRecords,
    fetchAttendanceRecords,
    deleteAttendanceSession,
    fetchQuestionBank,
    getCurrentSessionProfile,
    insertScore,
    isSupabaseConfigured,
    signUpUser,
    signInWithEmail,
    signOutUser,
} from "./supabase-client.js";
import { buildCategoryMap, getImageUrl, loadCategories } from "./category-config.js";

// ============================================================
// AUTH STATE
// ============================================================

// State user yang sedang login
let currentUser = null;

let categoryList = [];
let CATEGORIES = {};

// ============================================================
// STATE KUIS
// ============================================================
let currentCategory = null;
let selectedLevel = "shokyu";
let selectedYear = "all";
let rawCategoryQuestions = [];
let allQuestions = []; // Soal yang sudah difilter
let history = [];
let position = -1;
let unseen = new Set();
let userAnswers = {};
let resultsShown = false;
let secretAdminClicks = 0;

// STATE ABSENSI ADMIN
let attendanceProfiles = [];
let attendanceSession = null;
let attendanceRecords = new Map();
let attendancePanelOpen = false;
const ATTENDANCE_STATUSES = {
    pending: { label: "Belum ditandai", icon: "⚪" },
    present: { label: "Hadir", icon: "🟢" },
    late: { label: "Terlambat", icon: "🟡" },
    excused: { label: "Izin", icon: "🔵" },
    absent: { label: "Tidak hadir", icon: "🔴" },
};

// ============================================================
// INISIALISASI
// ============================================================
document.addEventListener("DOMContentLoaded", async () => {
    await initializeCategories();
    await checkUserSession();
    setupEventListeners();
    setupSecretAdminAccess();
});

async function initializeCategories() {
    categoryList = await loadCategories();
    CATEGORIES = buildCategoryMap(categoryList);
    renderCategoryCards();
}

function renderCategoryCards() {
    const grid = document.getElementById("category-grid");
    if (!grid) return;
    grid.innerHTML = "";
    categoryList.forEach((cat) => {
        const card = document.createElement("div");
        card.className = "category-card";
        card.setAttribute("role", "button");
        card.setAttribute("tabindex", "0");
        card.onclick = () => openCategoryConfig(cat.id);
        card.onkeydown = (event) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                openCategoryConfig(cat.id);
            }
        };
        card.innerHTML = `
            <div>
                <div class="cat-top">
                    <span class="cat-icon">${escapeHtml(cat.icon || "📘")}</span>
                    <span class="cat-count-badge" id="count-${cat.id}">0 Soal</span>
                </div>
                <h2 class="cat-title">${escapeHtml(cat.title || cat.name)}</h2>
                <div class="cat-subtitle">${escapeHtml(cat.subtitle || "")}</div>
                <p class="cat-desc">${escapeHtml(cat.description || "")}</p>
            </div>
            <button class="btn-start-cat">Pilih Bidang Ini &rarr;</button>
        `;
        grid.appendChild(card);
    });
}

// ============================================================
// SISTEM AUTENTIKASI USER (Supabase)
// ============================================================

/**
 * Cek apakah ada sesi user Supabase yang masih aktif.
 * Dipanggil saat halaman dimuat.
 */
async function checkUserSession() {
    if (!isSupabaseConfigured()) {
        showLoginScreen();
        showLoginError("Supabase belum dikonfigurasi. Isi public/config/supabase.config.js lalu deploy ulang.");
        return;
    }

    try {
        currentUser = await getCurrentSessionProfile();
        if (currentUser) {
            if (!currentUser.is_admin && (currentUser.approval_status !== "approved" || currentUser.group_active === false)) {
                await signOutUser().catch(() => {});
                showLoginScreen();
                showLoginError(currentUser.group_active === false
                    ? "Grup Anda sedang dinonaktifkan. Silakan hubungi admin."
                    : currentUser.approval_status === "rejected"
                    ? "Pendaftaran Anda belum disetujui. Silakan hubungi sensei kumiai."
                    : "Pendaftaran Anda masih menunggu persetujuan admin.");
                return;
            }
            sessionStorage.setItem("quiz_current_user", JSON.stringify(currentUser));
            showMainApp();
            return;
        }
    } catch (e) {
        console.error("Gagal memeriksa session user:", e);
    }
    showLoginScreen();
}

function showLoginError(message) {
    const errorEl = document.getElementById("login-error");
    errorEl.textContent = message;
    errorEl.style.display = "block";
}

function showMainApp() {
    document.getElementById("screen-login").style.display = "none";
    document.getElementById("main-app").style.display = "block";
    document.getElementById("topbar-username").textContent = currentUser.name || currentUser.username;
    initializeAttendanceUI();
    updateCategoryCounts();
}

async function handleUserLogin(event) {
    event.preventDefault();
    const usernameInput = document.getElementById("login-username").value.trim();
    const passwordInput = document.getElementById("login-password").value.trim();
    const errorEl = document.getElementById("login-error");
    const submitBtn = event.target.querySelector('button[type="submit"]');

    submitBtn.disabled = true;
    submitBtn.textContent = "Memuat...";

    try {
        await signInWithEmail(usernameInput, passwordInput);
        currentUser = await getCurrentSessionProfile();
        if (!currentUser) throw new Error("Profil user tidak ditemukan.");
        if (!currentUser.is_admin && (currentUser.approval_status !== "approved" || currentUser.group_active === false)) {
            await signOutUser().catch(() => {});
            throw new Error(currentUser.group_active === false
                ? "Grup Anda sedang dinonaktifkan. Silakan hubungi admin."
                : currentUser.approval_status === "rejected"
                ? "Pendaftaran Anda belum disetujui. Silakan hubungi sensei kumiai."
                : "Pendaftaran Anda masih menunggu persetujuan admin.");
        }
        sessionStorage.setItem("quiz_current_user", JSON.stringify(currentUser));
        errorEl.style.display = "none";
        document.getElementById("login-username").value = "";
        document.getElementById("login-password").value = "";
        submitBtn.disabled = false;
        submitBtn.textContent = "Masuk →";
        showMainApp();
    } catch (e) {
        showLoginError(e.message || "Gagal login ke Supabase.");
        submitBtn.disabled = false;
        submitBtn.textContent = "Masuk →";
        document.getElementById("login-password").value = "";
    }
}

async function handleUserSignup(event) {
    event.preventDefault();
    const form = event.target;
    const name = document.getElementById("signup-name").value.trim();
    const groupName = document.getElementById("signup-group").value.trim();
    const email = document.getElementById("signup-email").value.trim();
    const password = document.getElementById("signup-password").value;
    const errorEl = document.getElementById("signup-error");
    const submitBtn = form.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = "Mendaftarkan...";
    errorEl.style.display = "none";
    try {
        await signUpUser(email, password, name, groupName);
        currentUser = await getCurrentSessionProfile();
        form.reset();
        showMainApp();
    } catch (e) {
        errorEl.textContent = e.message || "Pendaftaran gagal.";
        errorEl.style.display = "block";
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Daftar akun";
    }
}

function showSignupScreen() {
    document.getElementById("screen-login").style.display = "none";
    document.getElementById("screen-signup").style.display = "flex";
}

function showLoginScreen() {
    document.getElementById("screen-signup").style.display = "none";
    document.getElementById("screen-login").style.display = "flex";
    document.getElementById("main-app").style.display = "none";
}

async function handleUserLogout() {
    if (confirm("Apakah Anda yakin ingin keluar?")) {
        try {
            await signOutUser();
        } catch (e) {
            console.error("Gagal logout:", e);
        }
        currentUser = null;
        closeAttendancePanel();
        attendanceSession = null;
        attendanceRecords = new Map();
        sessionStorage.removeItem("quiz_current_user");
        // Reset kuis state
        currentCategory = null;
        allQuestions = [];
        history = [];
        position = -1;
        userAnswers = {};
        showLoginScreen();
    }
}

// ============================================================
// DATABASE SKOR (server API)
// ============================================================
async function getScoreRecords() {
    if (!currentUser) return [];
    try {
        return await fetchOwnScores(currentUser.id);
    } catch (e) { return []; }
}

async function saveScoreRecord(record) {
    if (!currentUser) return false;
    try {
        await insertScore({
            user_id: currentUser.id,
            username: record.username,
            name: record.name,
            category: record.category,
            category_name: record.categoryName,
            level: record.level,
            year: String(record.year),
            correct: record.correct,
            wrong: record.wrong,
            total: record.total,
            percentage: record.percentage,
            timestamp: record.timestamp,
        });
        return true;
    } catch (e) {
        console.error("Gagal simpan skor:", e);
        return false;
    }
}

// ============================================================
// UPDATE JUMLAH SOAL DI KARTU BIDANG
// ============================================================
async function updateCategoryCounts() {
    for (const cat of categoryList) {
        const catId = cat.id;
        const countBadge = document.getElementById("count-" + catId);
        if (!countBadge) continue;
        const questions = await getQuestionsForCategory(catId);
        countBadge.textContent = questions.length + " Soal";
    }
}

// ============================================================
// MENGAMBIL SOAL
// ============================================================
function normalizeQuestionRecord(question) {
    const legacyTranslation = question.translation || question.explanation || "";
    const hasSeparateExplanation = Boolean(question.translation);
    return {
        ...question,
        translation: legacyTranslation,
        explanation: hasSeparateExplanation
            ? (question.explanation || "")
            : (question.answer === "○"
                ? "Jawaban yang benar adalah ○ karena pernyataan pada soal dinilai sesuai dengan materi yang berlaku."
                : "Jawaban yang benar adalah × karena pernyataan pada soal dinilai tidak sesuai dengan materi yang berlaku."),
    };
}

function normalizeQuestionList(questions) {
    return Array.isArray(questions) ? questions.map(normalizeQuestionRecord) : [];
}

async function getQuestionsForCategory(catId) {
    const cat = CATEGORIES[catId];
    if (!cat || !currentUser) return [];
    try {
        const data = await fetchQuestionBank(catId);
        return normalizeQuestionList(data);
    } catch (err) {
        console.warn(`Gagal memuat bank soal ${catId}.`, err);
        return [];
    }
}

// ============================================================
// NAVIGASI LAYAR
// ============================================================
async function openCategoryConfig(catId) {
    const cat = CATEGORIES[catId];
    if (!cat) return;

    currentCategory = catId;
    rawCategoryQuestions = await getQuestionsForCategory(catId);

    document.getElementById("screen-categories").style.display = "none";
    document.getElementById("screen-quiz").style.display = "none";
    document.getElementById("screen-results").style.display = "none";
    document.getElementById("screen-config").style.display = "block";

    document.getElementById("config-cat-title").textContent = cat.name;

    selectedLevel = "shokyu";
    selectedYear = "all";

    renderLevelOptions();
    renderYearOptions();
    showLevelStep();
    updateConfigSummary();
}

function selectLevel(level) {
    selectedLevel = level;
    selectedYear = "all";
    renderLevelOptions();
    showYearStep();
}

function showLevelStep() {
    document.getElementById("config-step-level").style.display = "block";
    document.getElementById("config-step-year").style.display = "none";
}

function showYearStep() {
    renderYearOptions();
    updateConfigSummary();
    document.getElementById("config-step-level").style.display = "none";
    document.getElementById("config-step-year").style.display = "block";
}

function renderLevelOptions() {
    // Level langsung lanjut saat diklik, jadi tidak ada pilihan awal yang ditandai.
    document.getElementById("opt-level-shokyu").classList.remove("selected");
    document.getElementById("opt-level-senmonkyu").classList.remove("selected");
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

function renderYearOptions() {
    const container = document.getElementById("year-options-container");
    container.innerHTML = "";

    const levelQuestions = rawCategoryQuestions.filter(
        (q) => (q.level || "shokyu") === selectedLevel
    );
    const yearsSet = new Set();
    levelQuestions.forEach((q) => {
        const key = questionSetKey(q);
        if (key) yearsSet.add(key);
    });

    const sortedYears = Array.from(yearsSet).sort(compareSetKeys);

    const allOption = document.createElement("button");
    allOption.type = "button";
    allOption.className = "year-option";
    allOption.innerHTML = `<span class="year-option-mark">🌟</span><span class="year-option-text"><strong>Semua Tahun</strong><small>${levelQuestions.length} soal tersedia</small></span><span class="year-option-action">Mulai <span aria-hidden="true">→</span></span>`;
    allOption.onclick = () => selectYear("all");
    container.appendChild(allOption);

    sortedYears.forEach((yr) => {
        const count = levelQuestions.filter((q) => questionSetKey(q) === yr).length;
        const option = document.createElement("button");
        option.type = "button";
        option.className = "year-option";
        option.innerHTML = `<span class="year-option-mark">📅</span><span class="year-option-text"><strong>Tahun ${yr}</strong><small>${count} soal tersedia</small></span><span class="year-option-action">Mulai <span aria-hidden="true">→</span></span>`;
        option.onclick = () => selectYear(yr);
        container.appendChild(option);
    });
}

function selectYear(yr) {
    selectedYear = yr;
    renderYearOptions();
    updateConfigSummary();
    if (getFilteredQuestions().length > 0) launchQuiz();
}

function updateConfigSummary() {
    const matched = getFilteredQuestions();
    const countEl = document.getElementById("config-question-count");
    const detailEl = document.getElementById("config-summary-detail");

    countEl.textContent = matched.length + " Soal";

    const levelText = selectedLevel === "shokyu" ? "初級 (Shokyu)" : "専門級 (Senmonkyu)";
    const yearText = selectedYear === "all" ? "Semua Tahun" : "Tahun " + selectedYear;
    const sessionText = `Semua ${matched.length} soal`;
    detailEl.textContent = `${levelText} • ${yearText} • ${sessionText}`;

    if (matched.length === 0) {
        detailEl.textContent = `${levelText} • ${yearText} • Belum ada soal untuk kriteria ini`;
    }
}

function getFilteredQuestions() {
    return rawCategoryQuestions.filter((q) => {
        const matchLevel = (q.level || "shokyu") === selectedLevel;
        const matchYear =
            selectedYear === "all" || questionSetKey(q) === selectedYear;
        return matchLevel && matchYear;
    });
}

// ============================================================
// MULAI KUIS
// ============================================================
function launchQuiz() {
    const matched = getFilteredQuestions();
    allQuestions = [...matched].sort(() => Math.random() - 0.5);
    if (allQuestions.length === 0) {
        alert("Tidak ada soal yang cocok dengan pilihan level dan tahun tersebut.");
        return;
    }

    const cat = CATEGORIES[currentCategory];

    // Sembunyikan semua layar lain
    document.getElementById("screen-config").style.display = "none";
    document.getElementById("screen-results").style.display = "none";
    document.getElementById("screen-quiz").style.display = "flex";
    const topbarControls = document.getElementById("quiz-topbar-controls");
    if (topbarControls) topbarControls.style.display = "flex";

    document.getElementById("quiz-cat-name").textContent = cat.shortName;
    const levelName = selectedLevel === "shokyu" ? "🔰 初級" : "⭐ 専門級";
    const yearName = selectedYear === "all" ? "Semua Tahun" : selectedYear;
    document.getElementById("quiz-level-year-badge").textContent = `${levelName} • ${yearName}`;

    history = [];
    position = -1;
    unseen = new Set(allQuestions.map((q) => q.id));
    userAnswers = {};
    resultsShown = false;

    nextQuestion();
}

function backToConfig() {
    document.getElementById("screen-quiz").style.display = "none";
    document.getElementById("screen-results").style.display = "none";
    document.getElementById("screen-config").style.display = "block";
    const topbarControls = document.getElementById("quiz-topbar-controls");
    if (topbarControls) topbarControls.style.display = "none";
    showLevelStep();
    updateConfigSummary();
}

function backToCategories() {
    document.getElementById("screen-config").style.display = "none";
    document.getElementById("screen-quiz").style.display = "none";
    document.getElementById("screen-results").style.display = "none";
    document.getElementById("screen-categories").style.display = "block";
    const topbarControls = document.getElementById("quiz-topbar-controls");
    if (topbarControls) topbarControls.style.display = "none";
    currentCategory = null;
    updateCategoryCounts();
}

// ============================================================
// RENDER SOAL
// ============================================================
function updateScoreStats() {
    let correctCount = 0;
    let wrongCount = 0;
    for (const key in userAnswers) {
        if (userAnswers[key].isCorrect) {
            correctCount++;
        } else {
            wrongCount++;
        }
    }
    const statCorrect = document.getElementById("stat-correct");
    const statWrong = document.getElementById("stat-wrong");
    if (statCorrect) statCorrect.textContent = "Benar: " + correctCount;
    if (statWrong) statWrong.textContent = "Salah: " + wrongCount;
}

// Senmonkyu: cara baca ditampilkan hiragana, bukan romaji (ujian aslinya tanpa romaji).
const ROMAJI_KANA = {
    kya:"きゃ",kyu:"きゅ",kyo:"きょ",sha:"しゃ",shu:"しゅ",sho:"しょ",cha:"ちゃ",chu:"ちゅ",cho:"ちょ",
    nya:"にゃ",nyu:"にゅ",nyo:"にょ",hya:"ひゃ",hyu:"ひゅ",hyo:"ひょ",mya:"みゃ",myu:"みゅ",myo:"みょ",
    rya:"りゃ",ryu:"りゅ",ryo:"りょ",gya:"ぎゃ",gyu:"ぎゅ",gyo:"ぎょ",ja:"じゃ",ju:"じゅ",jo:"じょ",
    jya:"じゃ",jyu:"じゅ",jyo:"じょ",bya:"びゃ",byu:"びゅ",byo:"びょ",pya:"ぴゃ",pyu:"ぴゅ",pyo:"ぴょ",
    shi:"し",chi:"ち",tsu:"つ",she:"しぇ",che:"ちぇ",je:"じぇ",fa:"ふぁ",fi:"ふぃ",fe:"ふぇ",fo:"ふぉ",di:"でぃ",ti:"てぃ",wi:"うぃ",we:"うぇ",
    ka:"か",ki:"き",ku:"く",ke:"け",ko:"こ",sa:"さ",su:"す",se:"せ",so:"そ",
    ta:"た",te:"て",to:"と",na:"な",ni:"に",nu:"ぬ",ne:"ね",no:"の",
    ha:"は",hi:"ひ",fu:"ふ",hu:"ふ",he:"へ",ho:"ほ",ma:"ま",mi:"み",mu:"む",me:"め",mo:"も",
    ya:"や",yu:"ゆ",yo:"よ",ra:"ら",ri:"り",ru:"る",re:"れ",ro:"ろ",wa:"わ",wo:"を",
    ga:"が",gi:"ぎ",gu:"ぐ",ge:"げ",go:"ご",za:"ざ",ji:"じ",zu:"ず",ze:"ぜ",zo:"ぞ",
    da:"だ",de:"で",do:"ど",ba:"ば",bi:"び",bu:"ぶ",be:"べ",bo:"ぼ",pa:"ぱ",pi:"ぴ",pu:"ぷ",pe:"ぺ",po:"ぽ",
    a:"あ",i:"い",u:"う",e:"え",o:"お",
};
function romajiWordToKana(word) {
    let out = "";
    let i = 0;
    const w = word.toLowerCase();
    while (i < w.length) {
        const c = w[i];
        if (!/[a-z]/.test(c)) { out += c; i++; continue; }
        // sokuon: konsonan ganda (kecuali n)
        if (c === w[i + 1] && !"aiueon".includes(c)) { out += "っ"; i++; continue; }
        if (c === "t" && w.slice(i + 1, i + 3) === "ch") { out += "っ"; i++; continue; }
        if (c === "'") { i++; continue; }
        if (c === "n" && (i + 1 >= w.length || !"aiueoy".includes(w[i + 1]))) { out += "ん"; i++; continue; }
        let matched = false;
        for (const len of [3, 2, 1]) {
            const part = w.slice(i, i + len);
            if (ROMAJI_KANA[part]) { out += ROMAJI_KANA[part]; i += len; matched = true; break; }
        }
        if (!matched) { out += c; i++; }
    }
    return out;
}
function readingForDisplay(q) {
    if (!q.reading) return "";
    if (q.level !== "senmonkyu") return q.reading;
    return q.reading.split(/\s+/).map((token) => {
        const m = token.match(/^([^A-Za-z]*)([A-Za-z][A-Za-z']*)([^A-Za-z]*)$/);
        if (!m) return token;
        const [, pre, word, post] = m;
        const lower = word.toLowerCase();
        // partikel ditulis sesuai ejaan aslinya
        if (lower === "wa" || lower === "ha") return pre + "は" + post;
        if (lower === "wo") return pre + "を" + post;
        if (lower === "e") return pre + "へ" + post;
        if (/^[A-Z]{1,4}$/.test(word)) {
            const letters = {a:"エー",b:"ビー",c:"シー",d:"ディー",e:"イー",f:"エフ",g:"ジー",h:"エイチ",i:"アイ",j:"ジェー",k:"ケー",l:"エル",m:"エム",n:"エヌ",o:"オー",p:"ピー",q:"キュー",r:"アール",s:"エス",t:"ティー",u:"ユー",v:"ブイ",w:"ダブリュー",x:"エックス",y:"ワイ",z:"ゼット"};
            return pre + [...lower].map((ch) => letters[ch]).join("") + post;
        }
        return pre + romajiWordToKana(word) + post;
    }).join(" ");
}

function render() {
    const q = allQuestions.find((x) => x.id === history[position]);
    if (!q) return;

    document.getElementById("meta").textContent = `Soal #${q.id} ${questionSetKey(q) ? `(${questionSetKey(q)})` : ""}`;
    document.getElementById("question").textContent = q.question;
    document.getElementById("reading").textContent = readingForDisplay(q);
    const meaning = document.getElementById("meaning");
    if (meaning) meaning.textContent = q.translation || "Terjemahan belum tersedia.";

    const imgWrap = document.getElementById("question-image-wrap");
    const imgEl = document.getElementById("question-image");
    if (q.image && q.image.trim() !== "") {
        imgEl.src = q.image;
        imgWrap.style.display = "block";
    } else {
        imgEl.src = "";
        imgWrap.style.display = "none";
    }

    const btnTrue = document.getElementById("btn-true");
    const btnFalse = document.getElementById("btn-false");
    const feedback = document.getElementById("feedback");

    // Reset tampilan default
    btnTrue.className = "choice-btn";
    btnFalse.className = "choice-btn";
    feedback.style.display = "none";
    feedback.className = "feedback-box";
    renderChoiceButtons(q);

    const record = userAnswers[q.id];
    if (record) {
        // Soal sudah dijawab — tampilkan visual dan kunci jawaban
        applyAnswerVisuals(q, record.chosen, record.isCorrect);
        setAnswerButtonsDisabled(true);
    } else {
        setAnswerButtonsDisabled(false);
    }

    document.getElementById("back").disabled = position <= 0;
    const progressText = "Sudah muncul: " + history.length + " / " + allQuestions.length;
    const progressFooter = document.getElementById("progress");
    if (progressFooter) progressFooter.textContent = progressText;
    const topbarContext = document.getElementById("topbar-quiz-context");
    if (topbarContext) {
        topbarContext.textContent = [
            document.getElementById("quiz-cat-name")?.textContent,
            document.getElementById("quiz-level-year-badge")?.textContent,
            document.getElementById("meta")?.textContent,
        ].filter(Boolean).join(" · ");
    }

    updateScoreStats();
}

// ============================================================
// PILIH JAWABAN (Hanya bisa sekali per soal)
// ============================================================
function selectAnswer(choice) {
    const q = allQuestions.find((x) => x.id === history[position]);
    if (!q) return;

    // Jika soal sudah dijawab, abaikan klik
    if (userAnswers[q.id]) return;

    const isCorrect = choice === q.answer;

    userAnswers[q.id] = {
        chosen: choice,
        isCorrect: isCorrect,
    };

    applyAnswerVisuals(q, choice, isCorrect);
    updateScoreStats();

    setAnswerButtonsDisabled(true);

    // Cek apakah ini soal terakhir yang belum dijawab
    // (semua soal sudah muncul dan semua sudah dijawab)
    checkIfQuizComplete();
}

/**
 * Cek apakah kuis sudah selesai: semua soal sudah muncul DAN dijawab.
 */
function checkIfQuizComplete() {
    if (unseen.size > 0) return; // masih ada soal yang belum muncul

    // Semua soal sudah muncul, cek apakah semua sudah dijawab
    const totalAnswered = Object.keys(userAnswers).length;
    if (totalAnswered >= allQuestions.length) {
        // Semua selesai — tampilkan hasil setelah jeda singkat
        setTimeout(() => showResults(), 800);
    }
}

// ============================================================
// TAMPILKAN LAYAR HASIL SKOR
// ============================================================
async function showResults() {
    // Cegah double-click atau dua event selesai yang masuk hampir bersamaan.
    if (resultsShown) return;
    resultsShown = true;
    const totalQ = allQuestions.length;
    let correct = 0;
    for (const key in userAnswers) {
        if (userAnswers[key].isCorrect) correct++;
    }
    const wrong = totalQ - correct;
    const pct = totalQ > 0 ? Math.round((correct / totalQ) * 100) : 0;

    // Tentukan trophy dan pesan berdasarkan nilai
    let trophy, title, subtitle;
    if (pct >= 90) {
        trophy = "🏆";
        title = "Luar Biasa! Nilai Sempurna!";
        subtitle = "Penguasaan materi Anda sangat baik!";
    } else if (pct >= 75) {
        trophy = "🥇";
        title = "Bagus! Kamu Lulus!";
        subtitle = "Tetap semangat untuk meningkatkan nilai!";
    } else if (pct >= 60) {
        trophy = "🥈";
        title = "Hampir Lulus!";
        subtitle = "Perlu belajar lagi untuk soal yang salah.";
    } else {
        trophy = "📚";
        title = "Perlu Lebih Banyak Latihan";
        subtitle = "Jangan menyerah, coba lagi setelah belajar!";
    }

    document.getElementById("results-trophy").textContent = trophy;
    document.getElementById("results-title").textContent = title;
    document.getElementById("results-subtitle").textContent = subtitle;
    document.getElementById("results-score-pct").textContent = pct + "%";
    document.getElementById("results-correct").textContent = correct;
    document.getElementById("results-wrong").textContent = wrong;
    document.getElementById("results-total").textContent = totalQ;

    // Warna lingkaran skor berdasarkan nilai
    const scoreCircle = document.getElementById("results-score-circle");
    scoreCircle.className = "results-score-circle";
    if (pct >= 75) {
        scoreCircle.classList.add("score-pass");
    } else if (pct >= 60) {
        scoreCircle.classList.add("score-near");
    } else {
        scoreCircle.classList.add("score-fail");
    }

    // Info bidang, level, tahun
    const cat = CATEGORIES[currentCategory];
    const levelName = selectedLevel === "shokyu" ? "初級 (Shokyu)" : "専門級 (Senmonkyu)";
    const yearName = selectedYear === "all" ? "Semua Tahun" : "Tahun " + selectedYear;
    document.getElementById("results-meta-info").textContent =
        `${cat ? cat.shortName : ""} • ${levelName} • ${yearName}`;

    // Simpan skor ke database
    let scoreSaved = false;
    if (currentUser) {
        const record = {
            username: currentUser.username,
            name: currentUser.name || currentUser.username,
            category: currentCategory,
            categoryName: cat ? cat.name : currentCategory,
            level: selectedLevel,
            year: selectedYear,
            correct: correct,
            wrong: wrong,
            total: totalQ,
            percentage: pct,
            timestamp: new Date().toISOString(),
        };
        scoreSaved = await saveScoreRecord(record);
    }

    const scoreSaveStatus = document.getElementById("score-save-status");
    if (scoreSaveStatus) {
        scoreSaveStatus.className = scoreSaved ? "score-save-status success" : "score-save-status warning";
        scoreSaveStatus.textContent = scoreSaved
            ? "✅ Skor berhasil disimpan ke riwayat akun Anda."
            : "⚠️ Skor belum berhasil disimpan. Silakan hubungi admin atau coba lagi nanti.";
    }



    // Tampilkan layar hasil
    document.getElementById("screen-quiz").style.display = "none";
    document.getElementById("screen-results").style.display = "block";
}

// ============================================================
// APPLY VISUAL JAWABAN
// ============================================================
function isChoiceQuestion(q) {
    return q.type === "choice" && Array.isArray(q.choices) && q.choices.length > 0;
}

function renderChoiceButtons(q) {
    const tfContainer = document.getElementById("tf-container");
    const mcContainer = document.getElementById("mc-container");
    const mcPanel = document.getElementById("mc-panel");
    const controlsDock = document.getElementById("quiz-controls-dock");
    if (!mcContainer) return;
    if (!isChoiceQuestion(q)) {
        if (mcPanel) mcPanel.style.display = "none";
        mcContainer.innerHTML = "";
        if (tfContainer) tfContainer.style.display = "";
        if (controlsDock) controlsDock.classList.remove("mc-mode");
        return;
    }
    if (tfContainer) tfContainer.style.display = "none";
    if (mcPanel) mcPanel.style.display = "";
    if (controlsDock) controlsDock.classList.add("mc-mode");
    mcContainer.innerHTML = "";
    q.choices.forEach((choice, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "choice-btn mc-btn";
        btn.dataset.choice = String(idx + 1);
        btn.innerHTML = `<span class="symbol">${["①", "②", "③", "④"][idx] || idx + 1}</span><span class="mc-text">${escapeHtml(choice.text)}${choice.translation ? `<small>${escapeHtml(choice.translation)}</small>` : ""}</span>`;
        btn.onclick = () => selectAnswer(String(idx + 1));
        mcContainer.appendChild(btn);
    });
}

function setAnswerButtonsDisabled(disabled) {
    document.getElementById("btn-true").disabled = disabled;
    document.getElementById("btn-false").disabled = disabled;
    document.querySelectorAll("#mc-container .mc-btn").forEach((btn) => {
        btn.disabled = disabled;
    });
}

function applyAnswerVisuals(q, choice, isCorrect) {
    const btnTrue = document.getElementById("btn-true");
    const btnFalse = document.getElementById("btn-false");
    const feedback = document.getElementById("feedback");
    const feedbackTitle = document.getElementById("feedback-title");
    const feedbackExplanation = document.getElementById("feedback-explanation");

    btnTrue.className = "choice-btn";
    btnFalse.className = "choice-btn";
    document.querySelectorAll("#mc-container .mc-btn").forEach((btn) => {
        btn.classList.remove("correct", "wrong", "reveal-correct");
    });

    if (isChoiceQuestion(q)) {
        document.querySelectorAll("#mc-container .mc-btn").forEach((btn) => {
            if (btn.dataset.choice === choice) {
                btn.classList.add(isCorrect ? "correct" : "wrong");
            } else if (!isCorrect && btn.dataset.choice === String(q.answer)) {
                btn.classList.add("reveal-correct");
            }
        });
        feedback.className = "feedback-box " + (isCorrect ? "correct-box" : "wrong-box");
        feedbackTitle.innerHTML = isCorrect
            ? "🎉 <span>Jawaban Kamu Tepat! (Benar)</span>"
            : "❌ <span>Jawaban Kamu Kurang Tepat!</span>";
        const correctChoice = q.choices[Number(q.answer) - 1];
        feedbackExplanation.innerHTML = `<strong>Kunci Jawaban: ${["①", "②", "③", "④"][Number(q.answer) - 1] || q.answer} ${escapeHtml(correctChoice?.text || "")}</strong>${q.explanation ? `<div class="feedback-reason">${escapeHtml(q.explanation)}</div>` : ""}`;
        feedback.style.display = "block";
        return;
    }

    if (isCorrect) {
        if (choice === "○") {
            btnTrue.classList.add("correct");
        } else {
            btnFalse.classList.add("correct");
        }
        feedback.className = "feedback-box correct-box";
        feedbackTitle.innerHTML = "🎉 <span>Jawaban Kamu Tepat! (Benar)</span>";
    } else {
        if (choice === "○") {
            btnTrue.classList.add("wrong");
            btnFalse.classList.add("reveal-correct");
        } else {
            btnFalse.classList.add("wrong");
            btnTrue.classList.add("reveal-correct");
        }
        feedback.className = "feedback-box wrong-box";
        feedbackTitle.innerHTML = "❌ <span>Jawaban Kamu Kurang Tepat!</span>";
    }

    feedbackExplanation.innerHTML = `<strong>Kunci Jawaban: ${
        q.answer === "○" ? "○ (BENAR)" : "✕ (SALAH)"
    }</strong>${q.explanation ? `<div class="feedback-reason">${escapeHtml(q.explanation)}</div>` : ""}`;
    feedback.style.display = "block";
}

// ============================================================
// NAVIGASI SOAL
// ============================================================
function nextQuestion() {
    if (position < history.length - 1) {
        position++;
        render();
        return;
    }
    if (unseen.size === 0) {
        // Semua soal sudah pernah muncul — jika semua sudah dijawab, tampilkan hasil
        const totalAnswered = Object.keys(userAnswers).length;
        if (totalAnswered >= allQuestions.length) {
            showResults();
        }
        return;
    }
    const arr = [...unseen];
    const id = arr[Math.floor(Math.random() * arr.length)];
    unseen.delete(id);
    history.push(id);
    position++;
    render();
}

function prevQuestion() {
    if (position > 0) {
        position--;
        render();
    }
}

function resetSession() {
    if (confirm("Mulai ulang seluruh sesi kuis ini dari awal?")) {
        launchQuiz();
    }
}

// ============================================================
// ABSENSI ADMIN
// ============================================================
function localDateString(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

async function initializeAttendanceUI() {
    if (!currentUser?.is_admin) {
        return;
    }

    document.getElementById("attendance-date").value = localDateString();
    try {
        attendanceProfiles = (await fetchAdminProfiles()).filter((profile) =>
            !profile.is_admin && profile.approval_status === "approved" && profile.group_name
        );
        populateAttendanceGroups();
    } catch (error) {
        showAttendanceFeedback("Daftar peserta belum dapat dimuat. Pastikan migrasi database absensi sudah dijalankan.", true);
        console.error("Gagal memuat peserta absensi:", error);
    }
}

function populateAttendanceGroups() {
    const select = document.getElementById("attendance-group-select");
    if (!select) return;
    const groups = [...new Set(attendanceProfiles.map((profile) => profile.group_name.trim()))]
        .sort((a, b) => a.localeCompare(b, "id"));
    select.innerHTML = groups.length
        ? groups.map((group) => `<option value="${escapeHtml(group)}">${escapeHtml(group)}</option>`).join("")
        : `<option value="">Belum ada grup peserta</option>`;
}

function toggleAttendancePanel() {
    if (!currentUser?.is_admin) return;
    const panel = document.getElementById("attendance-panel");
    if (!panel) return;
    attendancePanelOpen = !attendancePanelOpen;
    if (attendancePanelOpen) updateAttendancePanelPosition();
    panel.classList.toggle("open", attendancePanelOpen);
    document.getElementById("attendance-backdrop")?.classList.toggle("open", attendancePanelOpen);
    panel.setAttribute("aria-hidden", String(!attendancePanelOpen));
}

function updateAttendancePanelPosition() {
    const topbar = document.querySelector(".user-topbar");
    const panel = document.getElementById("attendance-panel");
    const backdrop = document.getElementById("attendance-backdrop");
    if (!topbar || !panel || !backdrop) return;
    const top = Math.max(0, Math.ceil(topbar.getBoundingClientRect().bottom));
    panel.style.top = `${top}px`;
    panel.style.height = `calc(100vh - ${top}px)`;
    backdrop.style.top = `${top}px`;
}

function closeAttendancePanel() {
    attendancePanelOpen = false;
    document.getElementById("attendance-panel")?.classList.remove("open");
    document.getElementById("attendance-backdrop")?.classList.remove("open");
    document.getElementById("attendance-panel")?.setAttribute("aria-hidden", "true");
}

async function startAttendanceSession() {
    if (!currentUser?.is_admin) return;
    const groupName = document.getElementById("attendance-group-select")?.value;
    const sessionDate = document.getElementById("attendance-date")?.value;
    const title = document.getElementById("attendance-title")?.value.trim() || "Pertemuan";
    const button = document.getElementById("attendance-start-btn");
    if (!groupName || !sessionDate) {
        showAttendanceFeedback("Pilih grup dan tanggal terlebih dahulu.", true);
        return;
    }

    button.disabled = true;
    button.textContent = "Memuat sesi...";
    try {
        attendanceSession = await fetchLatestAttendanceSession(groupName, sessionDate);
        if (!attendanceSession) {
            attendanceSession = await createAttendanceSession({
                admin_id: currentUser.id,
                group_name: groupName,
                session_date: sessionDate,
                title,
            });
        }
        const existing = await fetchAttendanceRecords(attendanceSession.id);
        attendanceRecords = new Map(existing.map((record) => [record.user_id, record]));

        const roster = attendanceProfiles.filter((profile) => profile.group_name.trim() === groupName);
        const missing = roster
            .filter((profile) => !attendanceRecords.has(profile.id))
            .map((profile) => ({
                session_id: attendanceSession.id,
                user_id: profile.id,
                name: profile.name || profile.username,
                status: "pending",
            }));
        if (missing.length) {
            const created = await upsertAttendanceRecords(missing);
            created.forEach((record) => attendanceRecords.set(record.user_id, record));
        }
        renderAttendanceRoster(roster);
        showAttendanceFeedback(`Sesi ${formatAttendanceDate(attendanceSession.session_date)} siap digunakan.`);
    } catch (error) {
        showAttendanceFeedback(error.message || "Sesi absensi gagal dibuka.", true);
        console.error("Gagal membuka sesi absensi:", error);
    } finally {
        button.disabled = false;
        button.textContent = "Buka / Buat Sesi";
    }
}

function formatAttendanceDate(value) {
    if (!value) return "";
    return new Date(`${value}T00:00:00`).toLocaleDateString("id-ID", {
        day: "numeric", month: "long", year: "numeric",
    });
}

function renderAttendanceRoster(roster) {
    const info = document.getElementById("attendance-session-info");
    const summary = document.getElementById("attendance-summary");
    const actions = document.getElementById("attendance-actions");
    const list = document.getElementById("attendance-roster");
    info.style.display = "block";
    info.innerHTML = `<strong>${escapeHtml(attendanceSession.title || "Pertemuan")}</strong><span>${formatAttendanceDate(attendanceSession.session_date)} · ${escapeHtml(attendanceSession.group_name)}</span><button type="button" class="attendance-delete-btn" onclick="deleteCurrentAttendanceSession()">🗑️ Hapus sesi</button>`;
    actions.style.display = "flex";
    list.innerHTML = roster.length ? roster.map((profile) => {
        const record = attendanceRecords.get(profile.id) || { status: "pending" };
        const status = ATTENDANCE_STATUSES[record.status] || ATTENDANCE_STATUSES.pending;
        return `<div class="attendance-person" data-user-id="${escapeHtml(profile.id)}">
            <div class="attendance-person-name"><span class="attendance-status-dot status-${record.status}">${status.icon}</span><span>${escapeHtml(profile.name || profile.username)}</span></div>
            <select class="attendance-status-select status-${record.status}" onchange="updateAttendanceStatus('${escapeHtml(profile.id)}', this.value)">
                ${Object.entries(ATTENDANCE_STATUSES).map(([key, value]) => `<option value="${key}" ${record.status === key ? "selected" : ""}>${value.icon} ${value.label}</option>`).join("")}
            </select>
        </div>`;
    }).join("") : `<div class="attendance-empty">Tidak ada peserta aktif di grup ini.</div>`;
    updateAttendanceSummary();
}

async function deleteCurrentAttendanceSession() {
    if (!currentUser?.is_admin || !attendanceSession) return;
    const sessionLabel = `${attendanceSession.title || "Pertemuan"} (${formatAttendanceDate(attendanceSession.session_date)})`;
    if (!confirm(`Hapus sesi ${sessionLabel}? Semua data absensi dalam sesi ini juga akan dihapus.`)) return;

    try {
        await deleteAttendanceSession(attendanceSession.id);
        attendanceSession = null;
        attendanceRecords = new Map();
        document.getElementById("attendance-session-info").style.display = "none";
        document.getElementById("attendance-summary").style.display = "none";
        document.getElementById("attendance-actions").style.display = "none";
        document.getElementById("attendance-roster").innerHTML = `<div class="attendance-empty">Sesi dihapus. Pilih tanggal atau grup untuk membuat sesi baru.</div>`;
        showAttendanceFeedback("Sesi dan seluruh data absensinya berhasil dihapus.");
    } catch (error) {
        showAttendanceFeedback(error.message || "Sesi gagal dihapus.", true);
    }
}

async function updateAttendanceStatus(userId, status) {
    if (!attendanceSession || !ATTENDANCE_STATUSES[status]) return;
    const profile = attendanceProfiles.find((item) => item.id === userId);
    if (!profile) return;
    try {
        const updated = await upsertAttendanceRecords([{
            session_id: attendanceSession.id,
            user_id: userId,
            name: profile.name || profile.username,
            status,
            marked_at: status === "pending" ? null : new Date().toISOString(),
        }]);
        if (updated[0]) attendanceRecords.set(userId, updated[0]);
        updateAttendanceSummary();
        const row = document.querySelector(`.attendance-person[data-user-id="${CSS.escape(userId)}"]`);
        if (row) {
            row.querySelector(".attendance-status-dot").className = `attendance-status-dot status-${status}`;
            row.querySelector(".attendance-status-dot").textContent = ATTENDANCE_STATUSES[status].icon;
            row.querySelector(".attendance-status-select").className = `attendance-status-select status-${status}`;
        }
    } catch (error) {
        showAttendanceFeedback(error.message || "Status absensi gagal disimpan.", true);
    }
}

async function markRemainingAttendance(status) {
    if (!attendanceSession) return;
    const roster = attendanceProfiles.filter((profile) => profile.group_name.trim() === attendanceSession.group_name);
    const targets = roster.filter((profile) => (attendanceRecords.get(profile.id)?.status || "pending") === "pending");
    if (!targets.length) return;
    try {
        const saved = await upsertAttendanceRecords(targets.map((profile) => ({
            session_id: attendanceSession.id,
            user_id: profile.id,
            name: profile.name || profile.username,
            status,
            marked_at: new Date().toISOString(),
        })));
        saved.forEach((record) => attendanceRecords.set(record.user_id, record));
        renderAttendanceRoster(roster);
    } catch (error) {
        showAttendanceFeedback(error.message || "Absensi gagal disimpan.", true);
    }
}

function updateAttendanceSummary() {
    const summary = document.getElementById("attendance-summary");
    if (!summary || !attendanceSession) return;
    const records = [...attendanceRecords.values()].filter((record) => record.session_id === attendanceSession.id);
    const present = records.filter((record) => record.status === "present" || record.status === "late").length;
    const marked = records.filter((record) => record.status !== "pending").length;
    summary.style.display = "block";
    summary.innerHTML = `<strong>${present} hadir</strong><span>${marked} ditandai · ${records.length} peserta</span>`;
}

function showAttendanceFeedback(message, isError = false) {
    const feedback = document.getElementById("attendance-feedback");
    if (!feedback) return;
    feedback.textContent = message;
    feedback.className = `attendance-feedback${isError ? " error" : ""}`;
}

// ============================================================
// LIGHTBOX GAMBAR
// ============================================================
function openImageLightbox(src) {
    const modal = document.getElementById("image-lightbox-modal");
    const img = document.getElementById("lightbox-img");
    if (modal && img && src) {
        img.src = src;
        modal.classList.add("open");
    }
}

function closeImageLightbox() {
    const modal = document.getElementById("image-lightbox-modal");
    if (modal) {
        modal.classList.remove("open");
    }
}

// ============================================================
// EVENT LISTENERS & SHORTCUT KEYBOARD
// ============================================================
function setupEventListeners() {
    document.getElementById("next").onclick = nextQuestion;
    document.getElementById("back").onclick = prevQuestion;
    window.addEventListener("resize", () => {
        if (attendancePanelOpen) updateAttendancePanelPosition();
    });

    window.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            closeImageLightbox();
            closeAttendancePanel();
            return;
        }

        if (["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) return;

        if (currentUser?.is_admin && !e.ctrlKey && !e.altKey && !e.metaKey && e.key.toLowerCase() === "l") {
            e.preventDefault();
            toggleAttendancePanel();
            return;
        }

        // Shortcut rahasia admin: Alt + A atau Ctrl + Shift + A
        if (
            (e.altKey && e.key.toLowerCase() === "a") ||
            (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "a")
        ) {
            e.preventDefault();
            window.location.href = "admin.html";
            return;
        }

        if (
            document.getElementById("screen-quiz") &&
            document.getElementById("screen-quiz").style.display !== "none"
        ) {
            if (e.key === "1" || e.key.toLowerCase() === "o") {
                selectAnswer("○");
            } else if (e.key === "2" || e.key.toLowerCase() === "x") {
                selectAnswer("×");
            } else if (e.key === "ArrowRight") {
                nextQuestion();
            } else if (e.key === "ArrowLeft") {
                prevQuestion();
            }
        }
    });
}

function setupSecretAdminAccess() {
    const triggers = ["hero-badge-title", "meta"];
    triggers.forEach((elId) => {
        const el = document.getElementById(elId);
        if (el) {
            el.addEventListener("click", () => {
                secretAdminClicks++;
                if (secretAdminClicks >= 5) {
                    secretAdminClicks = 0;
                    window.location.href = "admin.html";
                }
                setTimeout(() => {
                    secretAdminClicks = 0;
                }, 2000);
            });
        }
    });
}

function escapeHtml(text) {
    if (!text) return "";
    const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" };
    return String(text).replace(/[&<>"']/g, (m) => map[m]);
}

// ============================================================
// FALLBACK DATA BAWAAN
// ============================================================

// Expose functions to global scope for inline HTML handlers
window.checkUserSession = checkUserSession;
window.showLoginScreen = showLoginScreen;
window.showMainApp = showMainApp;
window.handleUserLogin = handleUserLogin;
window.handleUserSignup = handleUserSignup;
window.showSignupScreen = showSignupScreen;
window.handleUserLogout = handleUserLogout;
window.getScoreRecords = getScoreRecords;
window.saveScoreRecord = saveScoreRecord;
window.updateCategoryCounts = updateCategoryCounts;
window.getQuestionsForCategory = getQuestionsForCategory;
window.openCategoryConfig = openCategoryConfig;
window.selectLevel = selectLevel;
window.showLevelStep = showLevelStep;
window.showYearStep = showYearStep;
window.renderLevelOptions = renderLevelOptions;
window.renderYearOptions = renderYearOptions;
window.selectYear = selectYear;
window.updateConfigSummary = updateConfigSummary;
window.getFilteredQuestions = getFilteredQuestions;
window.launchQuiz = launchQuiz;
window.backToConfig = backToConfig;
window.backToCategories = backToCategories;
window.updateScoreStats = updateScoreStats;
window.render = render;
window.selectAnswer = selectAnswer;
window.checkIfQuizComplete = checkIfQuizComplete;
window.showResults = showResults;
window.applyAnswerVisuals = applyAnswerVisuals;
window.nextQuestion = nextQuestion;
window.prevQuestion = prevQuestion;
window.resetSession = resetSession;
window.openImageLightbox = openImageLightbox;
window.closeImageLightbox = closeImageLightbox;
window.toggleAttendancePanel = toggleAttendancePanel;
window.closeAttendancePanel = closeAttendancePanel;
window.startAttendanceSession = startAttendanceSession;
window.updateAttendanceStatus = updateAttendanceStatus;
window.markRemainingAttendance = markRemainingAttendance;
window.deleteCurrentAttendanceSession = deleteCurrentAttendanceSession;
window.setupEventListeners = setupEventListeners;
window.setupSecretAdminAccess = setupSecretAdminAccess;
window.escapeHtml = escapeHtml;
