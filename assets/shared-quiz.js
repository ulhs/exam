let questions = [];

const questionEl = document.getElementById("question");
const optionsContainer = document.getElementById("options-container");
const questionWrapper = document.getElementById("question-wrapper");
const scoreDisplay = document.getElementById("score-display");
const timerEl = document.createElement("div");
timerEl.id = "quiz-timer";
if (scoreDisplay) {
    scoreDisplay.parentNode.insertBefore(timerEl, scoreDisplay.nextSibling);
} else {
    document.body.appendChild(timerEl);
}

const backBtn = document.querySelector(".btn-home");
const nameBadge = document.getElementById("student-name-badge");
const bgToggle = document.getElementById("bg-toggle");
const _audioProbe = document.createElement("audio");
const _audioExt = _audioProbe && _audioProbe.canPlayType && _audioProbe.canPlayType("audio/wav") ? "wav" : "mp3";
const correctAudio = new Audio("../assets/sounds/correct." + _audioExt);
const incorrectAudio = new Audio("../assets/sounds/incorrect." + _audioExt);
const footerEl = document.querySelector(".app-footer");
const loaderEl = document.getElementById("loader-overlay");

const progressBarContainer = document.createElement("div");
progressBarContainer.id = "timer-progress-container";
const progressBar = document.createElement("div");
progressBar.id = "timer-progress-bar";
progressBarContainer.appendChild(progressBar);
document.body.appendChild(progressBarContainer);

let timerInterval = null;
let isQuizActive = false;

// Prevent accidental navigation
window.addEventListener('beforeunload', (event) => {
    if (isQuizActive) {
        event.preventDefault();
        event.returnValue = uiText.leaveWarning;
    }
});

// Default configuration if not provided
const config = window.QUIZ_CONFIG || {
    grade: "10",
    scoreKey: "g10_scores",
    addedStudentsKey: "added_students_g10",
    examTitle: "Term 1 Grade 10 Examination"
};
const requestedTerm = new URLSearchParams(window.location.search).get("term") ?? "1";
const isValidTerm = ["1", "2", "3"].includes(requestedTerm);
const requestedSubjectCode = new URLSearchParams(window.location.search).get("subject");
config.term = isValidTerm ? Number(requestedTerm) : null;
const sectionsByGrade = {
    "7": { salazar: "Salazar", balunto: "Balunto" },
    "8": { cuachon: "Cuachon", diama: "Diama" },
    "9": { aguas: "Aguas", laogan: "Laogan" },
    "10": { capili: "Capili" },
    "11": { academics: "Academics", techpro: "TechPro" },
    "12": { humss: "HUMSS", fcs: "FCS", css: "CSS" }
};
const examSections = sectionsByGrade[config.grade] || {};
const uiTextByLocale = {
    en: {
        enterName: "Sign in to start ",
        studentIdPlaceholder: "Student ID Number",
        pinPlaceholder: "8-digit PIN",
        newPinPlaceholder: "Choose a new 8-digit PIN",
        confirmPinPlaceholder: "Confirm new PIN",
        changePinButton: "Change PIN and Continue",
        pinChangeRequired: "First use: choose a new PIN to continue.",
        pinMismatch: "PINs must match and contain 8 digits.",
        loading: "Loading...",
        start: "Start",
        official: "Official Assessment",
        selfCheck: "Self-Check Mode",
        modePlaceholder: "Select Exam Mode",
        modeAriaLabel: "Exam Mode",
        subjectAriaLabel: "Subject",
        loadingSubjects: "Loading subjects...",
        selectSubject: "Select a subject",
        noActiveSubjects: "No active subjects",
        sectionAriaLabel: "Section",
        selectSection: "Select your section",
        keyboardTip: "Enter your Student ID Number and 8-digit PIN. First-time sign-in requires a new PIN.",
        invalidTerm: "Invalid examination term. Return to the portal and select a term.",
        subjectLoadError: "Ask the administrator to add or activate a subject for this grade.",
        question: "Question",
        score: "Score",
        confirm: "Are you sure about your answer to Question #",
        yes: "YES",
        no: "NO",
        recorded: "Answer recorded.",
        correct: "Correct!",
        incorrect: "Not quite. Review the choices and try the next question.",
        next: "Next Question",
        finished: "You have completed ",
        selfCheckFinished: "Self-Check complete for ",
        review: "Review Answers",
        backToResult: "Back to Result",
        backToMenu: "Back to Menu",
        repeat: "Repeat Exam",
        repeatPrompt: "Would you like to retake the exam?<br><small>Select Back to Menu to switch to the next student.</small>",
        repeatSelfCheck: "Would you like to start Self-Check Mode again?",
        repeatOfficial: "Are you sure you want to repeat the exam? Your current score has already been recorded.",
        startError: "Unable to verify your student record or load the exam. Please contact your teacher.",
        submitError: "Your exam could not be submitted. Please contact your teacher.",
        noQuestions: "Error: No questions found. Please contact your teacher.",
        optionsLoadError: "Exam options could not be loaded. Return to the portal or contact your teacher.",
        repeatStartError: "Unable to start another exam attempt. Please contact your teacher.",
        anonymousSignInUnavailable: "Student sign-in is unavailable. Ask the administrator to enable Anonymous Sign-Ins in Supabase Authentication, then try again.",
        reviewAnswer: "Your Answer",
        noAnswer: "No answer",
        correctAnswer: "Correct Answer",
        leaveActive: "Are you sure you want to leave this exam? Your current progress will not be saved.",
        leaveSaved: "Are you sure you want to leave this exam? Your current progress is saved.",
        timeExpired: "Time is up. Please answer all remaining questions before viewing your results.",
        answerAllQuestions: "Answer every question before viewing your results.",
        timeLeft: "Time Left",
        changeBackground: "Change Background",
        switchToDarkTheme: "Switch to dark theme",
        switchToLightTheme: "Switch to light theme",
        leaveWarning: "Are you sure you want to leave? Your progress will be lost."
    },
    fil: {
        enterName: "Mag-sign in para simulan ang ",
        studentIdPlaceholder: "Student ID Number",
        pinPlaceholder: "8-digit PIN",
        newPinPlaceholder: "Pumili ng bagong 8-digit PIN",
        confirmPinPlaceholder: "Kumpirmahin ang bagong PIN",
        changePinButton: "Palitan ang PIN at Magpatuloy",
        pinChangeRequired: "Unang gamit: pumili ng bagong PIN bago magpatuloy.",
        pinMismatch: "Dapat magkapareho ang mga PIN at may 8 digit.",
        loading: "Naglo-load...",
        start: "Magsimula",
        official: "Official Assessment",
        selfCheck: "Self-Check Mode",
        modePlaceholder: "Pumili ng Exam Mode",
        modeAriaLabel: "Exam Mode",
        subjectAriaLabel: "Subject",
        loadingSubjects: "Kinukuha ang mga subject...",
        selectSubject: "Pumili ng subject",
        noActiveSubjects: "Walang aktibong subject",
        sectionAriaLabel: "Section",
        selectSection: "Piliin ang Section",
        keyboardTip: "Ilagay ang Student ID Number at 8-digit PIN. Sa unang pagpasok, pumili ng bagong PIN.",
        invalidTerm: "Hindi wastong Term. Bumalik sa portal at pumili ng Term.",
        subjectLoadError: "Ipaalam sa administrator na magdagdag o mag-activate ng Subject para sa Grade na ito.",
        question: "Question",
        score: "Score",
        confirm: "Sigurado ka ba sa sagot mo sa Question #",
        yes: "OO",
        no: "HINDI",
        recorded: "Naitala ang sagot.",
        correct: "Tama!",
        incorrect: "Hindi tama. Suriing mabuti ang mga pagpipilian at subukan ang susunod na tanong.",
        next: "Next Question",
        finished: "Tapos na ang pagsagot mo sa ",
        selfCheckFinished: "Tapos na ang Self-Check Mode para sa ",
        review: "Review Answers",
        backToResult: "Back to Result",
        backToMenu: "Back to Menu",
        repeat: "Repeat Exam",
        repeatPrompt: "Gusto mo bang ulitin ang Repeat Exam?<br><small>Piliin ang Back to Menu para sa susunod na estudyante.</small>",
        repeatSelfCheck: "Gusto mo bang ulitin ang Self-Check Mode?",
        repeatOfficial: "Sigurado ka bang gusto mong ulitin ang pagsusulit? Naitala na ang iyong kasalukuyang Score.",
        startError: "Hindi ma-verify ang iyong tala bilang estudyante o ma-load ang pagsusulit. Makipag-ugnayan sa iyong guro.",
        submitError: "Hindi naisumite ang iyong pagsusulit. Makipag-ugnayan sa iyong guro.",
        noQuestions: "Walang nahanap na mga tanong. Makipag-ugnayan sa iyong guro.",
        optionsLoadError: "Hindi ma-load ang mga opsyon sa pagsusulit. Bumalik sa portal o makipag-ugnayan sa iyong guro.",
        repeatStartError: "Hindi masimulan ang panibagong pagsagot. Makipag-ugnayan sa iyong guro.",
        anonymousSignInUnavailable: "Hindi available ang pag-sign in ng estudyante. Ipa-enable sa administrator ang Anonymous Sign-Ins sa Supabase Authentication, saka subukan muli.",
        reviewAnswer: "Your Answer",
        noAnswer: "Walang sagot",
        correctAnswer: "Correct Answer",
        leaveActive: "Sigurado ka bang gusto mong umalis sa pagsusulit? Hindi mase-save ang iyong kasalukuyang sagot.",
        leaveSaved: "Sigurado ka bang gusto mong umalis sa pagsusulit? Naka-save ang iyong kasalukuyang progreso.",
        timeExpired: "Ubos na ang oras. Sagutan ang lahat ng natitirang Question bago makita ang resulta.",
        answerAllQuestions: "Sagutan muna ang bawat Question bago makita ang resulta.",
        timeLeft: "Time Left",
        changeBackground: "Baguhin ang larawan sa likuran",
        switchToDarkTheme: "Lumipat sa madilim na tema",
        switchToLightTheme: "Lumipat sa maliwanag na tema",
        leaveWarning: "Sigurado ka bang gusto mong umalis? Mawawala ang iyong progreso."
    }
};
function normalizeSubjectIdentifier(value) {
    return String(value || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]/g, "");
}
const filipinoSubjectIdentifiers = new Set([
    "ve",
    "valueseducation",
    "fil",
    "filipino",
    "ap",
    "aralingpanlipunan"
]);
function getSubjectLocale(subjectCode, subjectName) {
    const identifiers = [subjectCode, subjectName].map(normalizeSubjectIdentifier);
    return identifiers.some((identifier) => filipinoSubjectIdentifiers.has(identifier)) ? "fil" : "en";
}
let activeLocale = requestedSubjectCode ? getSubjectLocale(requestedSubjectCode) : "en";
let uiText = uiTextByLocale[activeLocale];
function buildExamTitle(subjectName) {
    if (!isValidTerm) return uiText.invalidTerm;
    return subjectName
        ? `Term ${config.term || 1}, Grade ${config.grade} ${subjectName} Exam`
        : `Term ${config.term || 1}, Grade ${config.grade} Exam`;
}
config.examTitle = buildExamTitle();
function applyDocumentLanguage() {
    document.documentElement.lang = activeLocale;
    if (backBtn) {
        backBtn.setAttribute("aria-label", uiText.backToMenu);
        backBtn.title = uiText.backToMenu;
    }
    if (bgToggle) {
        bgToggle.setAttribute("aria-label", uiText.changeBackground);
        bgToggle.title = uiText.changeBackground;
    }
    const themeToggle = document.querySelector("[data-theme-toggle]");
    if (themeToggle) {
        const isDark = document.documentElement.classList.contains("dark-mode");
        const themeLabel = isDark ? uiText.switchToLightTheme : uiText.switchToDarkTheme;
        themeToggle.setAttribute("aria-label", themeLabel);
        themeToggle.title = themeLabel;
    }
    if (loaderTextEl) loaderTextEl.textContent = uiText.loading;
}
function setSubjectLocale(subjectCode, subjectName) {
    activeLocale = getSubjectLocale(subjectCode, subjectName);
    uiText = uiTextByLocale[activeLocale];
    applyDocumentLanguage();
}
if (backBtn) {
    backBtn.href = `../index.html?term=${config.term || 1}`;
}
const loaderTextEl = loaderEl ? loaderEl.querySelector(".loader-text") : null;
applyDocumentLanguage();

function showLoader() {
    if (loaderEl) loaderEl.style.display = "flex";
}
function hideLoader() {
    if (loaderEl) loaderEl.style.display = "none";
}

function examStartErrorMessage(error) {
    const message = error?.message || "Unknown error";
    if (error?.code === "anonymous_provider_disabled" || /anonymous sign-ins are disabled/i.test(message)) {
        return uiText.anonymousSignInUnavailable;
    }
    return `${uiText.startError}\n\n${message}`;
}

let current = 0;
let score = 0;
let studentName = "";
let bgIndex = 1;
let examSessionId = null;
let submittedAnswers = [];
let submittedScore = null;
let assessmentMode = "";

let selectedAnswer = null;
let answered = false;
let confirmEl = null;
let feedbackEl = null;
let nextBtn = null;
const SCORE_KEY = config.scoreKey;
const ADDED_STUDENTS_KEY = config.addedStudentsKey;
let optionButtons = [];
let nameInputEl = null;
let startBtnEl = null;
let confirmYesBtnEl = null;
let confirmNoBtnEl = null;

function clearTransient() {
    if (confirmEl && confirmEl.parentNode) confirmEl.parentNode.removeChild(confirmEl);
    if (feedbackEl && feedbackEl.parentNode) feedbackEl.parentNode.removeChild(feedbackEl);
    if (nextBtn && nextBtn.parentNode) nextBtn.parentNode.removeChild(nextBtn);
    confirmEl = null;
    feedbackEl = null;
    nextBtn = null;
}

/**
 * Normalizes a name string for reliable comparison.
 */
function normalizeName(name) {
    if (!name) return "";
    return name.trim()
        .toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // Remove accents/diacritics
        .replace(/[\u200B-\u200D\uFEFF]/g, "") // Remove hidden zero-width chars/BOM
        .replace(/[^a-z0-9\s]/g, "") // Remove any remaining special symbols/punctuation
        .replace(/\s+/g, " "); // Normalize internal whitespace to single space
}

function shuffleQuestions(items) {
    const shuffled = [...items];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
}

function createFieldIcon(iconName) {
    const paths = {
        "id-card": '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="2"/><path d="M5.5 16c.7-1.5 1.7-2.2 3-2.2s2.3.7 3 2.2M14 9h4M14 13h4"/>',
        lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
        book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21z"/><path d="M4 5.5v13A2.5 2.5 0 0 1 6.5 16H20M8 7h8"/>',
        assessment: '<path d="M8 4H6a2 2 0 0 0-2 2v14h16V6a2 2 0 0 0-2-2h-2"/><rect x="9" y="2" width="6" height="4" rx="1"/><path d="m8 12 2 2 4-4M8 17h8"/>',
        students: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M16 5.5a3 3 0 0 1 0 5.8M18 14a5 5 0 0 1 3 4.5"/>',
    };
    const icon = document.createElement("span");
    icon.className = "mode-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[iconName]}</svg>`;
    return icon;
}

function createCredentialField(input, iconName) {
    const field = document.createElement("div");
    field.className = "name-input-field";
    field.append(createFieldIcon(iconName), input);
    return field;
}

function createSelectField(iconName) {
    const field = document.createElement("div");
    field.className = "mode-field";
    field.appendChild(createFieldIcon(iconName));
    return field;
}

async function showNameForm() {
    questionEl.textContent = uiText.enterName + config.examTitle;
    optionsContainer.innerHTML = "";
    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = uiText.studentIdPlaceholder;
    input.setAttribute("aria-label", uiText.studentIdPlaceholder);
    input.className = "name-input";
    input.autocomplete = "off";
    input.maxLength = 32;
    const studentIdField = createCredentialField(input, "id-card");
    const pinInput = document.createElement("input");
    pinInput.type = "password";
    pinInput.placeholder = uiText.pinPlaceholder;
    pinInput.setAttribute("aria-label", uiText.pinPlaceholder);
    pinInput.className = "name-input";
    pinInput.inputMode = "numeric";
    pinInput.autocomplete = "current-password";
    pinInput.maxLength = 8;
    const pinField = createCredentialField(pinInput, "lock");
    const pinChangeFields = document.createElement("div");
    pinChangeFields.style.display = "none";
    const newPinInput = document.createElement("input");
    newPinInput.type = "password";
    newPinInput.placeholder = uiText.newPinPlaceholder;
    newPinInput.setAttribute("aria-label", uiText.newPinPlaceholder);
    newPinInput.className = "name-input";
    newPinInput.inputMode = "numeric";
    newPinInput.autocomplete = "new-password";
    newPinInput.maxLength = 8;
    const confirmPinInput = document.createElement("input");
    confirmPinInput.type = "password";
    confirmPinInput.placeholder = uiText.confirmPinPlaceholder;
    confirmPinInput.setAttribute("aria-label", uiText.confirmPinPlaceholder);
    confirmPinInput.className = "name-input";
    confirmPinInput.inputMode = "numeric";
    confirmPinInput.autocomplete = "new-password";
    confirmPinInput.maxLength = 8;
    pinChangeFields.append(
        createCredentialField(newPinInput, "lock"),
        createCredentialField(confirmPinInput, "lock"),
    );
    let requiresPinChange = false;
    let currentPin = "";

    const startBtn = document.createElement("button");
    startBtn.textContent = uiText.start;
    startBtn.className = "start-btn";
    startBtn.disabled = true;
    startBtn.style.marginTop = "10px";

    const subjectField = createSelectField("book");
    const subjectSelect = document.createElement("select");
    subjectSelect.className = "mode-select";
    subjectSelect.setAttribute("aria-label", uiText.subjectAriaLabel);
    subjectSelect.innerHTML = `<option value="" selected disabled>${uiText.loadingSubjects}</option>`;
    subjectField.appendChild(subjectSelect);

    const modeField = document.createElement("div");
    modeField.className = "mode-field";

    const modeIcon = createFieldIcon("assessment");
    const modeSelect = document.createElement("select");
    modeSelect.className = "mode-select";
    modeSelect.setAttribute("aria-label", uiText.modeAriaLabel);
    modeSelect.innerHTML = `
        <option value="" selected disabled>${uiText.modePlaceholder}</option>
        <option value="official">${uiText.official}</option>
        <option value="self-check">${uiText.selfCheck}</option>
    `;

    modeField.appendChild(modeIcon);
    modeField.appendChild(modeSelect);

    const sectionField = createSelectField("students");
    const sectionSelect = document.createElement("select");
    sectionSelect.className = "mode-select";
    sectionSelect.setAttribute("aria-label", uiText.sectionAriaLabel);
    sectionSelect.innerHTML = `<option value="" selected disabled>${uiText.selectSection}</option>`;
    Object.entries(examSections).forEach(([value, label]) => {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = label;
        sectionSelect.appendChild(option);
    });
    sectionField.appendChild(sectionSelect);

    const updateStartButtonState = () => {
        const pinFieldsValid = requiresPinChange
            ? /^\d{8}$/.test(newPinInput.value) && newPinInput.value === confirmPinInput.value &&
                newPinInput.value !== input.value.trim() && newPinInput.value !== currentPin
            : /^\d{8}$/.test(pinInput.value);
        startBtn.disabled = !input.value.trim() || !pinFieldsValid || !subjectSelect.value ||
            !modeSelect.value || !sectionSelect.value || !isValidTerm;
    };
    modeSelect.addEventListener("change", updateStartButtonState);
    sectionSelect.addEventListener("change", updateStartButtonState);
    [input, pinInput, newPinInput, confirmPinInput].forEach((field) => field.addEventListener("input", updateStartButtonState));
    updateStartButtonState();

    const enyeHint = document.createElement("small");
    enyeHint.style.display = "block";
    enyeHint.style.marginTop = "8px";
    enyeHint.style.color = "#666";
    let subjectLoadStatus = "loading";
    const updateLocalizedFormText = () => {
        input.placeholder = uiText.studentIdPlaceholder;
        input.setAttribute("aria-label", uiText.studentIdPlaceholder);
        pinInput.placeholder = uiText.pinPlaceholder;
        pinInput.setAttribute("aria-label", uiText.pinPlaceholder);
        newPinInput.placeholder = uiText.newPinPlaceholder;
        newPinInput.setAttribute("aria-label", uiText.newPinPlaceholder);
        confirmPinInput.placeholder = uiText.confirmPinPlaceholder;
        confirmPinInput.setAttribute("aria-label", uiText.confirmPinPlaceholder);
        startBtn.textContent = requiresPinChange ? uiText.changePinButton : uiText.start;
        subjectSelect.setAttribute("aria-label", uiText.subjectAriaLabel);
        if (subjectSelect.options.length && !subjectSelect.value) {
            subjectSelect.options[0].textContent = subjectLoadStatus === "loading"
                ? uiText.loadingSubjects
                : subjectLoadStatus === "failed" ? uiText.noActiveSubjects : uiText.selectSubject;
        }
        modeSelect.setAttribute("aria-label", uiText.modeAriaLabel);
        modeSelect.options[0].textContent = uiText.modePlaceholder;
        modeSelect.options[1].textContent = uiText.official;
        modeSelect.options[2].textContent = uiText.selfCheck;
        sectionSelect.setAttribute("aria-label", uiText.sectionAriaLabel);
        if (sectionSelect.options.length) sectionSelect.options[0].textContent = uiText.selectSection;
        enyeHint.textContent = !isValidTerm
            ? uiText.invalidTerm
            : subjectLoadStatus === "failed" ? uiText.subjectLoadError : uiText.keyboardTip;
        questionEl.textContent = requiresPinChange
            ? uiText.pinChangeRequired
            : uiText.enterName + config.examTitle;
    };
    subjectSelect.addEventListener("change", () => {
        const subjectName = subjectSelect.selectedOptions[0]?.textContent || "";
        config.subjectCode = subjectSelect.value;
        setSubjectLocale(config.subjectCode, subjectName);
        config.examTitle = buildExamTitle(subjectName);
        updateLocalizedFormText();
        updateStartButtonState();
    });
    updateLocalizedFormText();

    optionsContainer.appendChild(studentIdField);
    optionsContainer.appendChild(pinField);
    optionsContainer.appendChild(pinChangeFields);
    optionsContainer.appendChild(subjectField);
    optionsContainer.appendChild(sectionField);
    optionsContainer.appendChild(modeField);
    optionsContainer.appendChild(startBtn);
    optionsContainer.appendChild(enyeHint);

    if (footerEl) footerEl.style.display = "block";
    nameInputEl = input;
    startBtnEl = startBtn;

    const { data: subjects, error: subjectsError } = await supabaseClient
        .from("exam_subjects")
        .select("subject_code, subject_name")
        .eq("grade", config.grade)
        .eq("is_active", true)
        .order("sort_order")
        .order("subject_name");
    subjectSelect.replaceChildren();
    if (subjectsError || !subjects?.length) {
        subjectLoadStatus = "failed";
        subjectSelect.disabled = true;
        subjectSelect.add(new Option(uiText.noActiveSubjects, ""));
    } else {
        subjectLoadStatus = "loaded";
        subjectSelect.add(new Option(uiText.selectSubject, ""));
        subjects.forEach((subject) => {
            subjectSelect.add(new Option(subject.subject_name, subject.subject_code));
        });
        updateLocalizedFormText();
        if (subjects.some((subject) => subject.subject_code === requestedSubjectCode)) {
            subjectSelect.value = requestedSubjectCode;
            subjectSelect.dispatchEvent(new Event("change"));
        }

    }
    updateLocalizedFormText();
    updateStartButtonState();

    input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
            startBtn.click();
        }
    });
    startBtn.addEventListener("click", async () => {
        const studentIdNumber = (input.value || "").trim();
        if (!studentIdNumber || (!requiresPinChange && !/^\d{8}$/.test(pinInput.value))) {
            input.style.borderColor = "#e74c3c";
            input.focus();
            return;
        }

        const selectedMode = modeSelect.value;
        const selectedSection = sectionSelect.value;
        if (!selectedSection) {
            sectionSelect.classList.add("invalid");
            sectionSelect.focus();
            setTimeout(() => sectionSelect.classList.remove("invalid"), 700);
            return;
        }
        if (!selectedMode) {
            modeSelect.classList.add("invalid");
            modeSelect.focus();
            setTimeout(() => modeSelect.classList.remove("invalid"), 700);
            return;
        }

        showLoader();
        startBtn.disabled = true;
        try {
            const auth = await supabaseClient.auth.getSession();
            if (!auth.data.session) {
                const signIn = await supabaseClient.auth.signInAnonymously();
                if (signIn.error) throw signIn.error;
            }

            let identity;
            if (requiresPinChange) {
                if (!/^\d{8}$/.test(newPinInput.value) || newPinInput.value !== confirmPinInput.value ||
                    newPinInput.value === studentIdNumber || newPinInput.value === currentPin) {
                    throw new Error(uiText.pinMismatch);
                }
                const newPin = newPinInput.value;
                identity = await invokeSupabaseFunction("student-auth", {
                    action: "change-pin",
                    student_id_number: studentIdNumber,
                    studentId: studentIdNumber,
                    currentPin,
                    newPin,
                });
                requiresPinChange = false;
                currentPin = newPin;
                pinInput.value = newPin;
                pinInput.disabled = false;
                pinField.style.display = "";
                pinChangeFields.style.display = "none";
                newPinInput.value = "";
                confirmPinInput.value = "";
                startBtn.textContent = uiText.start;
                questionEl.textContent = uiText.enterName + config.examTitle;
            } else {
                identity = await invokeSupabaseFunction("student-auth", {
                    action: "verify-pin",
                    student_id_number: studentIdNumber,
                    studentId: studentIdNumber,
                    pin: pinInput.value,
                    grade: config.grade,
                    section: selectedSection,
                });
                if (identity.requiresPinChange) {
                    requiresPinChange = true;
                    currentPin = pinInput.value;
                    input.disabled = true;
                    pinInput.disabled = true;
                    pinField.style.display = "none";
                    newPinInput.required = true;
                    confirmPinInput.required = true;
                    pinChangeFields.style.display = "grid";
                    startBtn.textContent = uiText.changePinButton;
                    questionEl.textContent = uiText.pinChangeRequired;
                    pinInput.value = "";
                    updateStartButtonState();
                    hideLoader();
                    return;
                }
            }

            const timerSettings = await loadSharedTimerSettings();
            assessmentMode = selectedMode;
            const exam = await invokeSupabaseFunction(assessmentMode === "self-check" ? "self-check" : "start-exam", {
                grade: config.grade,
                subjectCode: subjectSelect.value,
                section: selectedSection,
                term: config.term,
                student_id_number: studentIdNumber,
                studentId: studentIdNumber,
            });
            examSessionId = exam.sessionId || null;
            submittedAnswers = [];
            submittedScore = null;
            questions = shuffleQuestions(exam.questions);
            studentName = identity.displayName || exam.displayName;
            if (nameBadge) {
                nameBadge.textContent = studentName;
                nameBadge.style.display = "inline-block";
            }
            score = 0;
            current = 0;
            questions.forEach(q => {
                q.userAnswer = null;
                q.userAnswerIdx = null;
            });
            nameInputEl = null;
            startBtnEl = null;
            isQuizActive = true;
            startTimer(timerSettings);
            renderQuestion();
        } catch (e) {
            console.error("Exam start failed:", e);
            alert(e.message === uiText.pinMismatch ? e.message : examStartErrorMessage(e));
            startBtn.disabled = false;
        }
        hideLoader();
    });
}

function renderQuestion() {
    clearTransient();
    answered = false;
    selectedAnswer = null;
    selectedIdx = null;

    if (footerEl) footerEl.style.display = "none";

    if (questions.length === 0) {
        questionEl.textContent = uiText.noQuestions;
        optionsContainer.innerHTML = "";
        return;
    }

    if (current >= questions.length) {
        showFinalScore();
        return;
    }
    const q = questions[current];
    questionEl.textContent = uiText.question
        ? uiText.question + " " + (current + 1) + ". " + q.q
        : (current + 1) + ". " + q.q;
    optionsContainer.innerHTML = "";
    optionButtons = [];

    // Shuffle options before rendering and keep track of original index
    const shuffledOptions = q.a.map((opt, originalIdx) => ({ opt, originalIdx }));
    for (let i = shuffledOptions.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffledOptions[i], shuffledOptions[j]] = [shuffledOptions[j], shuffledOptions[i]];
    }

    shuffledOptions.forEach(item => {
        const btn = document.createElement("button");
        btn.textContent = item.opt;
        btn.className = "option-btn";
        btn.addEventListener("click", () => onOptionClick(item.opt, btn, item.originalIdx));
        optionsContainer.appendChild(btn);
        optionButtons.push(btn);
    });
    scoreDisplay.style.display = "block";
    scoreDisplay.textContent = uiText.score + ": " + score;
}

function allQuestionsAnswered() {
    return questions.length > 0 &&
        submittedAnswers.length === questions.length &&
        questions.every((question) => Number.isInteger(question.userAnswerIdx));
}

let hasSubmitted = false;

async function submitExam() {
    if (submittedScore !== null) return submittedScore;
    const result = await invokeSupabaseFunction("submit-exam", {
        sessionId: examSessionId,
        answers: submittedAnswers
    });
    submittedScore = result.score;
    score = result.score;
    return submittedScore;
}

async function showFinalScore() {
    if (!allQuestionsAnswered()) {
        const unansweredIndex = questions.findIndex((question) =>
            !Number.isInteger(question.userAnswerIdx)
        );
        if (unansweredIndex >= 0) {
            current = unansweredIndex;
            renderQuestion();
        }
        alert(uiText.answerAllQuestions);
        return;
    }

    isQuizActive = false;
    stopTimer();
    try {
        await submitExam();
    } catch (error) {
        console.error("Exam submission failed:", error);
        questionEl.textContent = uiText.submitError;
        optionsContainer.innerHTML = "";
        if (footerEl) footerEl.style.display = "block";
        return;
    }

    try {
        await invokeSupabaseFunction("student-auth", { action: "logout" });
    } catch (error) {
        console.warn("Could not revoke student verification after exam completion");
    }
    try {
        await supabaseClient.auth.signOut();
    } catch (error) {
        console.warn("Could not clear the local student session after exam completion");
    }

    let scoreColor = "#e74c3c";
    if (score > 40) scoreColor = "#27ae60";
    else if (score > 30) scoreColor = "#2980b9";
    else if (score > 20) scoreColor = "#f1c40f";
    else if (score > 10) scoreColor = "#e67e22";

    const resultLabel = assessmentMode === "self-check" ? uiText.selfCheckFinished : uiText.finished;
    questionEl.innerHTML = (studentName ? (escapeHTML(studentName) + ", ") : "") + 
        resultLabel + escapeHTML(config.examTitle) + ".<br>" +
        "<span style='font-size: 2.5rem; color: " + scoreColor + "; display: block; margin-top: 15px; font-weight: 800;'>" + 
        score + " / " + questions.length + "</span>";
        
    optionsContainer.innerHTML = "";
    scoreDisplay.style.display = "block";
    scoreDisplay.textContent = uiText.score + ": " + score;
    if (footerEl) footerEl.style.display = "block";
    
    // Add Repeat Exam instruction message
    const instructionMsg = document.createElement("p");
    instructionMsg.innerHTML = assessmentMode === "self-check"
        ? uiText.repeatSelfCheck
        : uiText.repeatPrompt;
    instructionMsg.style.marginTop = "20px";
    instructionMsg.style.color = "#555";
    instructionMsg.style.fontWeight = "600";
    optionsContainer.appendChild(instructionMsg);

    // Suggestion #3: Add Review Answers button
    const reviewBtn = document.createElement("button");
    reviewBtn.textContent = uiText.review;
    reviewBtn.className = "option-btn";
    reviewBtn.style.marginTop = "10px";
    reviewBtn.style.background = "linear-gradient(135deg, #f093fb, #f5576c)";
    reviewBtn.style.color = "white";
    reviewBtn.style.border = "none";
    reviewBtn.onclick = () => renderReview(questions);
    optionsContainer.appendChild(reviewBtn);

    // Add Repeat Exam button
    const repeatBtn = document.createElement("button");
    repeatBtn.textContent = uiText.repeat;
    repeatBtn.className = "option-btn";
    repeatBtn.style.marginTop = "10px";
    repeatBtn.style.background = "linear-gradient(135deg, #6dd5ed, #2193b0)";
    repeatBtn.style.color = "white";
    repeatBtn.style.border = "none";
    repeatBtn.onclick = async () => {
        const repeatMessage = assessmentMode === "self-check"
            ? uiText.repeatSelfCheck
            : uiText.repeatOfficial;
        if (!confirm(repeatMessage)) return;

        try {
            const timerSettings = await loadSharedTimerSettings();
            const exam = await invokeSupabaseFunction(assessmentMode === "self-check" ? "self-check" : "start-exam", {
                grade: config.grade,
                term: config.term,
                studentName
            });
            examSessionId = exam.sessionId || null;
            questions = shuffleQuestions(exam.questions);
            submittedAnswers = [];
            submittedScore = null;
            score = 0;
            current = 0;
            hasSubmitted = false;
            isQuizActive = true;
            startTimer(timerSettings);
            renderQuestion();
        } catch (error) {
            console.error("Repeat exam start failed:", error);
            alert(uiText.repeatStartError);
        }
    };
    optionsContainer.appendChild(repeatBtn);

    hasSubmitted = true;
}

function escapeHTML(str) {
    if (!str) return "";
    return str.replace(/[&<>"']/g, function(m) {
        return {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        }[m];
    });
}

// Suggestion #3: Post-Quiz Review Screen implementation
function renderReview(qs) {
    clearTransient();
    questionEl.textContent = uiText.review;
    optionsContainer.innerHTML = "";
    
    const reviewList = document.createElement("div");
    reviewList.className = "review-list";
    reviewList.style.maxHeight = "400px";
    reviewList.style.overflowY = "auto";
    reviewList.style.textAlign = "left";
    reviewList.style.padding = "10px";
    reviewList.style.border = "1px solid #ddd";
    reviewList.style.borderRadius = "8px";
    reviewList.style.background = "#f9f9f9";

    qs.forEach((q, index) => {
        const userAnswer = q.userAnswer;
        const userAnswerIdx = q.userAnswerIdx;
        const isCorrect = assessmentMode === "self-check" && userAnswerIdx === q.correctIdx;
        const correctText = assessmentMode === "self-check" && Number.isInteger(q.correctIdx)
            ? q.a[q.correctIdx]
            : "";
        
        const item = document.createElement("div");
        item.className = "review-item";
        item.style.marginBottom = "20px";
        item.style.paddingBottom = "10px";
        item.style.borderBottom = "1px solid #eee";
        
        item.innerHTML = `
            <p style="font-weight: 700; margin-bottom: 5px;">${index + 1}. ${escapeHTML(q.q)}</p>
            <p style="margin: 0; color: ${isCorrect ? '#27ae60' : '#e74c3c'}">
                <b>${uiText.reviewAnswer}:</b> ${escapeHTML(userAnswer) || uiText.noAnswer} ${isCorrect ? "✓" : "✗"}
            </p>
            ${correctText ? `<p style="margin: 0; color: #27ae60"><b>${uiText.correctAnswer}:</b> ${escapeHTML(correctText)}</p>` : ""}
        `;
        reviewList.appendChild(item);
    });
    
    optionsContainer.appendChild(reviewList);
    
    const backToResultBtn = document.createElement("button");
    backToResultBtn.textContent = uiText.backToResult;
    backToResultBtn.className = "option-btn";
    backToResultBtn.style.marginTop = "20px";
    backToResultBtn.onclick = showFinalScore;
    optionsContainer.appendChild(backToResultBtn);
}

let selectedIdx = null;

function onOptionClick(opt, btn, originalIdx) {
    if (answered) return;
    selectedAnswer = opt;
    selectedIdx = originalIdx;
    const all = optionsContainer.querySelectorAll("button");
    all.forEach(b => b.classList.remove("option-selected"));
    if (btn) btn.classList.add("option-selected");
    showConfirm();
}

function showConfirm() {
    if (confirmEl) confirmEl.remove();

    confirmEl = document.createElement("div");
    confirmEl.className = "modal-overlay";
    confirmEl.innerHTML = `
        <div class="modal-content">
            <p>${uiText.confirm}<b>${current + 1}</b>?</p>
            <div class="modal-buttons">
                <button class="confirm-btn yes">${uiText.yes}</button>
                <button class="confirm-btn no">${uiText.no}</button>
            </div>
        </div>
    `;

    document.body.appendChild(confirmEl);

    setTimeout(() => {
        confirmEl.classList.add("visible");
    }, 10);

    confirmYesBtnEl = confirmEl.querySelector(".yes");
    confirmNoBtnEl = confirmEl.querySelector(".no");

    confirmYesBtnEl.addEventListener("click", () => confirmYes(confirmYesBtnEl));
    confirmNoBtnEl.addEventListener("click", () => confirmNo(confirmNoBtnEl));

    document.addEventListener("keydown", handleConfirmKeydown);
}

function handleConfirmKeydown(e) {
    if (e.key === "Enter") {
        if (confirmYesBtnEl) {
            confirmYesBtnEl.click();
        }
    } else if (e.key === "Escape") {
        if (confirmNoBtnEl) {
            confirmNoBtnEl.click();
        }
    }
}

function confirmNo(btn) {
    if (btn) btn.classList.add("confirm-selected");
    if (confirmEl) {
        confirmEl.classList.remove("visible");
        setTimeout(() => {
            if (confirmEl) confirmEl.remove();
            confirmEl = null;
        }, 300);
    }
    confirmYesBtnEl = null;
    confirmNoBtnEl = null;
    document.removeEventListener("keydown", handleConfirmKeydown);
}

function confirmYes(btn) {
    if (answered || selectedAnswer === null || !Number.isInteger(selectedIdx)) return;
    answered = true;
    if (btn) btn.classList.add("confirm-selected");
    
    if (confirmEl) {
        confirmEl.classList.remove("visible");
        const oldModal = confirmEl;
        setTimeout(() => {
            if (oldModal && oldModal.parentNode) oldModal.parentNode.removeChild(oldModal);
        }, 300);
        confirmEl = null;
    }
    confirmYesBtnEl = null;
    confirmNoBtnEl = null;
    document.removeEventListener("keydown", handleConfirmKeydown);

    questions[current].userAnswer = selectedAnswer;
    questions[current].userAnswerIdx = selectedIdx;
    submittedAnswers.push({
        questionId: questions[current].id,
        selectedIndex: selectedIdx
    });

    confirmEl = document.createElement("div");
    confirmEl.className = "modal-overlay";
    
    let feedbackText = uiText.recorded;
    let feedbackClass = "feedback-neutral";
    if (assessmentMode === "self-check") {
        const isCorrect = selectedIdx === questions[current].correctIdx;
        if (isCorrect) {
            score += 1;
            scoreDisplay.textContent = uiText.score + ": " + score;
            feedbackText = uiText.correct;
            feedbackClass = "feedback-correct";
        } else {
            feedbackText = uiText.incorrect;
            feedbackClass = "feedback-incorrect";
        }
    }

    confirmEl.innerHTML = `
        <div class="modal-content">
            <div class="${feedbackClass}">${feedbackText}</div>
            <div class="modal-buttons">
                <button class="next-btn-pop">${uiText.next}</button>
            </div>
        </div>
    `;

    document.body.appendChild(confirmEl);
    setTimeout(() => {
        confirmEl.classList.add("visible");
    }, 10);

    nextBtn = confirmEl.querySelector(".next-btn-pop");
    nextBtn.addEventListener("click", () => {
        if (confirmEl) {
            confirmEl.classList.remove("visible");
            const feedbackModal = confirmEl;
            setTimeout(() => {
                if (feedbackModal && feedbackModal.parentNode) feedbackModal.parentNode.removeChild(feedbackModal);
            }, 300);
            confirmEl = null;
        }

        if (questionWrapper) {
            questionWrapper.classList.add("fade-out");
            setTimeout(() => {
                current++;
                renderQuestion();
                questionWrapper.classList.remove("fade-out");
                questionWrapper.classList.add("fade-in");
                setTimeout(() => {
                    questionWrapper.classList.remove("fade-in");
                }, 400);
            }, 400);
        } else {
            current++;
            renderQuestion();
        }
    });

    const buttons = optionsContainer.querySelectorAll("button");
    buttons.forEach(b => b.disabled = true);
}

function handleKeyShortcuts(e) {
    if (nameInputEl && startBtnEl && nameInputEl.offsetParent !== null) {
        if (e.key === "Enter") {
            startBtnEl.click();
        }
        return;
    }
    if (confirmEl && confirmEl.offsetParent !== null) {
        if (e.key === "Enter") {
            if (confirmYesBtnEl) confirmYesBtnEl.click();
            else if (nextBtn) nextBtn.click();
            return;
        }
        if (e.key === "Escape") {
            if (confirmNoBtnEl) confirmNoBtnEl.click();
            return;
        }
    }
    if (nextBtn && nextBtn.offsetParent !== null) {
        if (e.key === "Enter") {
            nextBtn.click();
            return;
        }
    }
    if (!answered && optionButtons && optionButtons.length > 0) {
        const n = parseInt(e.key, 10);
        if (!isNaN(n) && n >= 1 && n <= optionButtons.length) {
            const idx = n - 1;
            optionButtons[idx].click();
        }
    }
}

showNameForm().catch((error) => {
    console.error("Exam options could not be loaded:", error);
    questionEl.textContent = uiText.optionsLoadError;
});

if (backBtn) {
    backBtn.addEventListener("click", (e) => {
        e.preventDefault();
        const href = backBtn.getAttribute("href");
        const msg = isQuizActive ? uiText.leaveActive : uiText.leaveSaved;
        const ok = window.confirm(msg);
        if (ok && href) {
            isQuizActive = false; // Disable the beforeunload prompt
            window.location.href = href;
        }
    });
}

if (nameBadge) {
    nameBadge.style.display = "none";
}

function applyBackground() {
    document.body.style.backgroundImage = "url(../assets/background-images/bg" + bgIndex + ".png)";
}

if (bgToggle) {
    bgToggle.addEventListener("click", () => {
        bgIndex = bgIndex % 10 + 1;
        applyBackground();
    });
}

applyBackground();

function groupDependentQuestions(qs, grade) {
    const blocks = [];
    const visited = new Set();

    const dependencies = {
        "7": [[10, 11, 12, 13], [41, 42]],
        "8": [[7, 8, 9], [26, 27, 28, 29]],
        "9": [[20, 21]],
        "10": [[11, 12], [30, 31]]
    };

    const gradeDeps = dependencies[grade] || [];

    for (let i = 0; i < qs.length; i++) {
        if (visited.has(i)) continue;

        let foundGroup = null;
        for (const group of gradeDeps) {
            if (group.includes(i)) {
                foundGroup = group;
                break;
            }
        }

        if (foundGroup) {
            const block = [];
            for (const idx of foundGroup) {
                if (qs[idx]) {
                    block.push(qs[idx]);
                    visited.add(idx);
                }
            }
            blocks.push({ type: 'group', items: block });
        } else {
            blocks.push({ type: 'single', item: qs[i] });
            visited.add(i);
        }
    }
    return blocks;
}

function shuffleArray(blocks) {
    for (let i = blocks.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
    }

    const flattened = [];
    blocks.forEach(block => {
        if (block.type === 'group') {
            flattened.push(...block.items);
        } else {
            flattened.push(block.item);
        }
    });
    return flattened;
}

function parseTxtQuestions(text) {
    if (text.charCodeAt(0) === 0xFEFF) {
        text = text.slice(1);
    }
    const lines = text.split(/\r?\n/).map(l => l.trim());
    const qs = [];
    let q = null;
    let opts = [];
    const flush = () => {
        const cleanOpts = opts.filter(o => o !== null && o !== undefined);
        if (q && cleanOpts.length > 0) {
            qs.push({ q: q.trim(), a: cleanOpts, correct: null });
        }
        q = null;
        opts = [];
    };
    
    const qRe = /^(\d+)\.\s*(.+)$/;
    const labels = ["A.", "B.", "C.", "D."];

    for (let line of lines) {
        if (!line) continue;
        const qm = line.match(qRe);
        if (qm) {
            flush();
            q = qm[2].trim();
            continue;
        }
        
        let lineHasLabel = false;
        // More flexible labels: match A., B., C., D. or A, B, C, D followed by space
        const labelsWithDots = ["A.", "B.", "C.", "D."];
        const labelsWithoutDots = ["A ", "B ", "C ", "D "];
        
        labelsWithDots.forEach((label) => {
            let startIdx = line.indexOf(label);
            if (startIdx !== -1 && (startIdx === 0 || /\s/.test(line[startIdx - 1]))) {
                lineHasLabel = true;
            }
        });
        
        if (!lineHasLabel) {
            labelsWithoutDots.forEach((label) => {
                let startIdx = line.indexOf(label);
                if (startIdx !== -1 && (startIdx === 0 || /\s/.test(line[startIdx - 1]))) {
                    lineHasLabel = true;
                }
            });
        }

        if (lineHasLabel) {
            let currentLabelIndices = [];
            // Try dots first, then spaces
            const labelsToUse = ["A", "B", "C", "D"];
            labelsToUse.forEach((l, idx) => {
                // Check for "A."
                let dotLabel = l + ".";
                let dotPos = line.indexOf(dotLabel);
                if (dotPos !== -1 && (dotPos === 0 || /\s/.test(line[dotPos - 1]))) {
                    currentLabelIndices.push({ label: dotLabel, pos: dotPos, idx });
                } else {
                    // Check for "A "
                    let spaceLabel = l + " ";
                    let spacePos = line.indexOf(spaceLabel);
                    if (spacePos !== -1 && (spacePos === 0 || /\s/.test(line[spacePos - 1]))) {
                        currentLabelIndices.push({ label: spaceLabel, pos: spacePos, idx });
                    }
                }
            });
            
            currentLabelIndices.sort((a, b) => a.pos - b.pos);
            
            for (let i = 0; i < currentLabelIndices.length; i++) {
                let start = currentLabelIndices[i].pos + currentLabelIndices[i].label.length;
                let end = (i + 1 < currentLabelIndices.length) ? currentLabelIndices[i + 1].pos : line.length;
                let optText = line.substring(start, end).trim();
                if (optText) {
                    opts[currentLabelIndices[i].idx] = optText;
                }
            }
            continue;
        }

        if (q !== null) {
            q += " " + line;
        }
    }
    flush();
    return qs;
}

document.addEventListener("keydown", handleKeyShortcuts);

async function loadSharedTimerSettings() {
    const { data, error } = await supabaseClient
        .from('quiz_settings')
        .select('timer_enabled, duration_minutes, warning_minutes')
        .eq('id', 1)
        .maybeSingle();
    if (error) throw error;

    return {
        enabled: data?.timer_enabled ?? false,
        duration: data?.duration_minutes ?? 30,
        warning: data?.warning_minutes ?? 5
    };
}

function startTimer(settings) {
    if (!settings.enabled) {
        timerEl.style.display = 'none';
        progressBarContainer.style.display = 'none';
        return;
    }

    const totalSeconds = (settings.duration || 30) * 60;
    const warningSeconds = (settings.warning || 5) * 60;
    let timeLeft = totalSeconds;
    
    timerEl.style.display = 'block';
    timerEl.style.color = 'white'; // Reset color
    progressBarContainer.style.display = 'block';
    progressBar.style.width = '100%';
    progressBar.style.backgroundColor = '#27ae60'; // Green

    timerInterval = setInterval(() => {
        const minutes = Math.floor(timeLeft / 60);
        const seconds = timeLeft % 60;
        timerEl.textContent = `${uiText.timeLeft}: ${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;

        // Progress bar update
        const percent = (timeLeft / totalSeconds) * 100;
        progressBar.style.width = percent + '%';

        // Warning logic
        if (timeLeft <= warningSeconds) {
            timerEl.style.color = '#ff4757'; // Red warning
            progressBar.style.backgroundColor = '#ff4757';
            if (timeLeft <= 10) {
                timerEl.classList.add('timer-pulse');
            }
        }

        if (timeLeft <= 0) {
            clearInterval(timerInterval);
            timerInterval = null;
            timerEl.classList.remove('timer-pulse');
            if (!allQuestionsAnswered()) alert(uiText.timeExpired);
        } else {
            timeLeft--;
        }
    }, 1000);
}

function stopTimer() {
    clearInterval(timerInterval);
    timerInterval = null;
    timerEl.style.display = 'none';
    timerEl.classList.remove('timer-pulse');
    progressBarContainer.style.display = 'none';
}
