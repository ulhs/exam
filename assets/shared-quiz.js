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
const themeToggle = document.getElementById("theme-toggle");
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
        event.returnValue = 'Are you sure you want to leave? Your progress will be lost.';
    }
});

// Default configuration if not provided
const config = window.QUIZ_CONFIG || {
    grade: "10",
    scoreKey: "g10_scores",
    addedStudentsKey: "added_students_g10",
    examTitle: "Term 1 Grade 10 - VE Examination"
};
const isTleExam = config.grade === "9-tle";
const uiText = isTleExam ? {
    enterName: "Enter your name to start ",
    namePlaceholder: "Your full name",
    start: "Start",
    official: "Official Assessment",
    selfCheck: "Self-Check Mode",
    modePlaceholder: "Select exam mode",
    modeAriaLabel: "Exam mode",
    keyboardTip: "Tip: Press <b>Alt + N</b> for ñ or <b>Alt + Shift + N</b> for Ñ",
    question: "Question",
    score: "Score",
    confirm: "Are you sure about your answer to Question #",
    recorded: "Answer recorded.",
    correct: "Correct!",
    incorrect: "Not quite. Review the choices and try the next question.",
    next: "Next Question",
    finished: "You have completed ",
    selfCheckFinished: "Self-Check complete for ",
    review: "Review Answers",
    backToResult: "Back to Result",
    repeat: "Repeat Exam",
    repeatSelfCheck: "Would you like to start Self-Check Mode again?",
    repeatOfficial: "Are you sure you want to repeat the exam? Your current score has already been recorded.",
    startError: "Unable to verify your student record or load the exam. Please contact your teacher.",
    submitError: "Your exam could not be submitted. Please contact your teacher.",
    noQuestions: "Error: No questions found. Please contact your teacher.",
    timeLeft: "Time Left"
} : {
    enterName: "Ilagay ang pangalan mo para simulan ang ",
    namePlaceholder: "Buong pangalan",
    start: "Magsimula",
    official: "Opisyal na Pagsusulit",
    selfCheck: "Self-Check Mode",
    modePlaceholder: "Pumili ng mode ng pagsusulit",
    modeAriaLabel: "Mode ng pagsusulit",
    keyboardTip: "Tip: Pindutin ang <b>Alt + N</b> para sa ñ o <b>Alt + Shift + N</b> para sa Ñ",
    question: "Tanong",
    score: "Puntos",
    confirm: "Sigurado ka ba sa sagot mo sa Tanong #",
    recorded: "Naitala ang sagot.",
    correct: "Tama!",
    incorrect: "Hindi tama. Suriing mabuti ang mga pagpipilian at subukan ang susunod na tanong.",
    next: "Susunod na Tanong",
    finished: "Tapos na ang pagsagot mo sa ",
    selfCheckFinished: "Tapos na ang Self-Check para sa ",
    review: "Suriin ang mga Sagot",
    backToResult: "Bumalik sa Resulta",
    repeat: "Ulitin ang Pagsusulit",
    repeatSelfCheck: "Gusto mo bang ulitin ang Self-Check Mode?",
    repeatOfficial: "Sigurado ka bang gusto mong ulitin ang pagsusulit? Naitala na ang iyong kasalukuyang puntos.",
    startError: "Hindi ma-verify ang iyong tala bilang estudyante o ma-load ang pagsusulit. Makipag-ugnayan sa iyong guro.",
    submitError: "Hindi naisumite ang iyong pagsusulit. Makipag-ugnayan sa iyong guro.",
    noQuestions: "Walang nahanap na mga tanong. Makipag-ugnayan sa iyong guro.",
    timeLeft: "Natitirang Oras"
};
if (backBtn) backBtn.textContent = isTleExam ? "Back to Menu" : "Bumalik sa Menu";
const loaderTextEl = loaderEl ? loaderEl.querySelector(".loader-text") : null;
if (loaderTextEl) loaderTextEl.textContent = isTleExam ? "Loading..." : "Naglo-load...";

function showLoader() {
    if (loaderEl) loaderEl.style.display = "flex";
}
function hideLoader() {
    if (loaderEl) loaderEl.style.display = "none";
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

function showNameForm() {
    questionEl.textContent = uiText.enterName + config.examTitle;
    optionsContainer.innerHTML = "";
    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = uiText.namePlaceholder;
    input.className = "name-input";
    const startBtn = document.createElement("button");
    startBtn.textContent = uiText.start;
    startBtn.className = "start-btn";
    startBtn.disabled = true;
    startBtn.style.marginTop = "10px";

    const modeField = document.createElement("div");
    modeField.className = "mode-field";

    const modeIcon = document.createElement("span");
    modeIcon.className = "mode-icon";
    modeIcon.textContent = "▣";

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

    const updateStartButtonState = () => {
        startBtn.disabled = !modeSelect.value;
    };
    modeSelect.addEventListener("change", updateStartButtonState);
    updateStartButtonState();

    const enyeHint = document.createElement("small");
    enyeHint.innerHTML = uiText.keyboardTip;
    enyeHint.style.display = "block";
    enyeHint.style.marginTop = "8px";
    enyeHint.style.color = "#666";

    optionsContainer.appendChild(input);
    optionsContainer.appendChild(modeField);
    optionsContainer.appendChild(startBtn);
    optionsContainer.appendChild(enyeHint);

    if (footerEl) footerEl.style.display = "block";
    nameInputEl = input;
    startBtnEl = startBtn;

    input.addEventListener("keydown", (e) => {
        // Alt + N shortcut for ñ/Ñ
        if (e.altKey && (e.key === "n" || e.key === "N")) {
            e.preventDefault();
            const char = e.shiftKey ? "Ñ" : "ñ";
            const start = input.selectionStart;
            const end = input.selectionEnd;
            const text = input.value;
            input.value = text.substring(0, start) + char + text.substring(end);
            input.selectionStart = input.selectionEnd = start + 1;
            return;
        }
        if (e.key === "Enter") {
            startBtn.click();
        }
    });
    startBtn.addEventListener("click", async () => {
        const val = (input.value || "").trim();
        if (!val) {
            input.style.borderColor = "#e74c3c";
            input.focus();
            return;
        }

        const selectedMode = modeSelect.value;
        if (!selectedMode) {
            modeSelect.classList.add("invalid");
            modeSelect.focus();
            setTimeout(() => modeSelect.classList.remove("invalid"), 700);
            return;
        }

        showLoader();
        try {
            const auth = await supabaseClient.auth.getSession();
            if (!auth.data.session) {
                const signIn = await supabaseClient.auth.signInAnonymously();
                if (signIn.error) throw signIn.error;
            }

            assessmentMode = selectedMode;
            const exam = await invokeSupabaseFunction(assessmentMode === "self-check" ? "self-check" : "start-exam", {
                grade: config.grade,
                studentName: val
            });
            examSessionId = exam.sessionId || null;
            submittedAnswers = [];
            submittedScore = null;
            questions = shuffleQuestions(exam.questions);
            studentName = exam.displayName;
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
            startTimer();
            renderQuestion();
        } catch (e) {
            console.error("Exam start failed:", e);
            alert(uiText.startError + "\n\n" + (e.message || "Unknown error"));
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
    questionEl.textContent = uiText.question + " " + (current + 1) + ". " + q.q;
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
        : (isTleExam ? "Would you like to retake the exam?" : "Gusto mo bang ulitin ang pagsusulit?<br><small>Pindutin ang 'Bumalik sa Menu' para sa susunod na estudyante.</small>");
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
    repeatBtn.onclick = () => {
        const repeatMessage = assessmentMode === "self-check"
            ? uiText.repeatSelfCheck
            : uiText.repeatOfficial;
        if (confirm(repeatMessage)) {
            invokeSupabaseFunction(assessmentMode === "self-check" ? "self-check" : "start-exam", {
                grade: config.grade,
                studentName
            }).then((exam) => {
                examSessionId = exam.sessionId || null;
                questions = shuffleQuestions(exam.questions);
                submittedAnswers = [];
                submittedScore = null;
                score = 0;
                current = 0;
                hasSubmitted = false;
                renderQuestion();
            }).catch((error) => {
                console.error("Repeat exam start failed:", error);
                alert("Unable to start another exam attempt. Please contact your teacher.");
            });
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
                <b>${isTleExam ? "Your Answer" : "Iyong Sagot"}:</b> ${escapeHTML(userAnswer) || (isTleExam ? "No answer" : "Walang sagot")} ${isCorrect ? "✓" : "✗"}
            </p>
            ${correctText ? `<p style="margin: 0; color: #27ae60"><b>Correct Answer:</b> ${escapeHTML(correctText)}</p>` : ""}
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
                <button class="confirm-btn yes">YES</button>
                <button class="confirm-btn no">NO</button>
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
    if (answered) return;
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

showNameForm();

if (backBtn) {
    backBtn.addEventListener("click", (e) => {
        e.preventDefault();
        const href = backBtn.getAttribute("href");
        let msg = isTleExam
            ? "Are you sure you want to leave this exam? Your current progress will not be saved."
            : "Sigurado ka bang gusto mong umalis sa pagsusulit? Hindi mase-save ang iyong kasalukuyang sagot.";
        if (!isQuizActive) {
            msg = isTleExam
                ? "Are you sure you want to leave this exam? Your current progress is saved."
                : "Sigurado ka bang gusto mong umalis sa pagsusulit? Naka-save ang iyong kasalukuyang progreso.";
        }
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

function updateThemeToggleLabel() {
    const isDark = document.body.classList.contains("dark-mode");
    if (themeToggle) {
        themeToggle.title = isDark ? "Switch to Light" : "Switch to Dark";
        themeToggle.textContent = isDark ? "☀" : "☾";
    }
}

if (bgToggle) {
    bgToggle.addEventListener("click", () => {
        bgIndex = bgIndex % 10 + 1;
        applyBackground();
    });
}

if (themeToggle) {
    themeToggle.addEventListener("click", () => {
        document.body.classList.toggle("dark-mode");
        updateThemeToggleLabel();
    });
}

applyBackground();
updateThemeToggleLabel();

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

function startTimer() {
    const settings = JSON.parse(localStorage.getItem('quiz_timer_settings')) || {};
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
            timerEl.classList.remove('timer-pulse');
            alert(isTleExam
                ? "Time's up! Your answers will be submitted automatically."
                : "Ubos na ang oras! Awtomatikong isusumite ang iyong mga sagot.");
            showFinalScore();
        } else {
            timeLeft--;
        }
    }, 1000);
}

function stopTimer() {
    clearInterval(timerInterval);
    timerEl.style.display = 'none';
    timerEl.classList.remove('timer-pulse');
    progressBarContainer.style.display = 'none';
}
