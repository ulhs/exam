const assignmentSelect = document.getElementById('assignment');
const assignmentCardList = document.getElementById('assignment-cards');
const uploadForm = document.getElementById('upload-form');
const uploadButton = document.getElementById('upload-button');
const previewButton = document.getElementById('preview-button');
const uploadStatus = document.getElementById('upload-status');
const readinessSummary = document.getElementById('readiness-summary');
const readinessPanel = document.getElementById('readiness-panel');
const readinessIndicator = document.getElementById('readiness-indicator');
const readinessList = document.getElementById('readiness-list');
const questionsTemplateButton = document.getElementById('questions-template-button');
const answerKeyTemplateButton = document.getElementById('answer-key-template-button');
const filePreview = document.getElementById('file-preview');
const previewList = document.getElementById('preview-list');
const questionFileInput = document.getElementById('questions-file');
const answerKeyFileInput = document.getElementById('answer-key-file');
const assignmentsByValue = new Map();
const assignmentPaletteBySubject = new Map();
const assignmentPalettes = ['teal', 'amber', 'coral', 'orchid', 'lime', 'berry'];
const workspaceTabs = Array.from(document.querySelectorAll('.workspace-tab'));
const resultsModeInputs = Array.from(document.querySelectorAll('input[name="results-mode"]'));
const resultsTableBody = document.getElementById('results-table-body');
const resultsStatus = document.getElementById('results-status');
const resultsCount = document.getElementById('results-count');
const itemAnalysisModeInputs = Array.from(document.querySelectorAll('input[name="item-analysis-mode"]'));
const itemAnalysisStatus = document.getElementById('item-analysis-status');
const itemAnalysisSummary = document.getElementById('item-analysis-summary');
const itemAnalysisReports = document.getElementById('item-analysis-reports');
const runItemAnalysisButton = document.getElementById('run-item-analysis-button');
const exportItemAnalysisCsvButton = document.getElementById('export-item-analysis-csv-button');
const exportItemAnalysisXlsxButton = document.getElementById('export-item-analysis-xlsx-button');
const tosTemplateButton = document.getElementById('tos-template-button');
const tosFileInput = document.getElementById('tos-file');
const saveTosButton = document.getElementById('save-tos-button');
const tosApprovalConfirmation = document.getElementById('tos-approved-confirmation');
const tosStatus = document.getElementById('tos-status');
const itemAnalysisThresholdInputs = {
    difficultyMin: document.getElementById('analysis-difficulty-min'),
    difficultyMax: document.getElementById('analysis-difficulty-max'),
    discriminationMin: document.getElementById('analysis-discrimination-min'),
    competencyMpsMin: document.getElementById('analysis-competency-mps-min'),
    groupSizeMin: document.getElementById('analysis-group-size-min'),
};
const rosterSearch = document.getElementById('roster-search');
const clearRosterSearch = document.getElementById('clear-roster-search');
const rosterTableBody = document.getElementById('roster-table-body');
const rosterStatus = document.getElementById('roster-status');
const rosterCount = document.getElementById('roster-count');
const historyTableBody = document.getElementById('history-table-body');
const historyStatus = document.getElementById('history-status');
const overviewStatus = document.getElementById('overview-status');
const assignmentSummary = document.getElementById('assignment-summary');
const questionsFileName = document.getElementById('questions-file-name');
const answerKeyFileName = document.getElementById('answer-key-file-name');
const maxFileBytes = 1_400_000;
let preflightValid = false;
let currentResults = [];
let currentRoster = [];
let latestItemAnalysis = null;
let itemAnalysisRequestId = 0;
let currentUserId = null;
let uploadInProgress = false;

function sectionName(grade, section) {
    const sections = {
        '7': { salazar: 'Salazar', balunto: 'Balunto' },
        '8': { cuachon: 'Cuachon', diama: 'Diama' },
        '9': { aguas: 'Aguas', laogan: 'Laogan' },
        '10': { capili: 'Capili' },
        '11': { academics: 'Academics', techpro: 'TechPro' },
        '12': { humss: 'HUMSS', fcs: 'FCS', css: 'CSS' },
    };
    return sections[grade]?.[section] || section;
}

function selectedAssignment() {
    return assignmentsByValue.get(assignmentSelect.value) || null;
}

function updateAssignmentCardSelection() {
    assignmentCardList.querySelectorAll('.assignment-card').forEach((card) => {
        const selected = card.dataset.assignmentValue === assignmentSelect.value;
        card.setAttribute('aria-pressed', String(selected));
        card.disabled = assignmentSelect.disabled;
        card.querySelector('.assignment-card-selected').hidden = !selected;
    });
}

function setAssignmentSelectionDisabled(disabled) {
    assignmentSelect.disabled = disabled;
    updateAssignmentCardSelection();
}

function renderAssignmentCards() {
    assignmentCardList.replaceChildren();
    if (!assignmentsByValue.size) {
        const emptyState = document.createElement('li');
        emptyState.className = 'assignment-empty';
        emptyState.textContent = 'No assigned classes are linked to this account. Contact an administrator if you believe this is incorrect.';
        assignmentCardList.appendChild(emptyState);
        assignmentCardList.setAttribute('aria-busy', 'false');
        return;
    }

    assignmentsByValue.forEach((assignment, value) => {
        const subjectKey = `${assignment.grade}|${assignment.subject_code}`;
        if (!assignmentPaletteBySubject.has(subjectKey)) {
            assignmentPaletteBySubject.set(subjectKey, assignmentPalettes[assignmentPaletteBySubject.size % assignmentPalettes.length]);
        }
        const item = document.createElement('li');
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'assignment-card';
        card.dataset.assignmentValue = value;
        card.dataset.palette = assignmentPaletteBySubject.get(subjectKey);
        card.setAttribute('aria-pressed', 'false');

        const top = document.createElement('span');
        top.className = 'assignment-card-top';
        const subject = document.createElement('span');
        subject.className = 'assignment-card-subject';
        subject.textContent = assignment.subject_name;
        const selected = document.createElement('span');
        selected.className = 'assignment-card-selected';
        selected.textContent = 'Selected';
        selected.hidden = true;
        top.append(subject, selected);

        const meta = document.createElement('span');
        meta.className = 'assignment-card-meta';
        meta.textContent = `Grade ${assignment.grade} · ${sectionName(assignment.grade, assignment.section)}`;
        const term = document.createElement('span');
        term.className = 'assignment-term';
        term.textContent = `Term ${assignment.term}`;
        meta.appendChild(term);

        const states = document.createElement('span');
        states.className = 'assignment-card-states';
        [
            ['Questions', assignment.readiness?.questions],
            ['Answer key', assignment.readiness?.answerKey],
            ['Roster', assignment.readiness?.roster],
        ].forEach(([label, ready]) => {
            const state = document.createElement('span');
            state.className = 'assignment-state';
            state.dataset.state = ready ? 'ready' : 'missing';
            state.textContent = `${label}: ${ready ? 'Ready' : 'Missing'}`;
            states.appendChild(state);
        });

        card.append(top, meta, states);
        card.addEventListener('click', () => {
            if (assignmentSelect.value === value) return;
            assignmentSelect.value = value;
            assignmentSelect.dispatchEvent(new Event('change', { bubbles: true }));
        });
        item.appendChild(card);
        assignmentCardList.appendChild(item);
    });
    assignmentCardList.setAttribute('aria-busy', 'false');
    updateAssignmentCardSelection();
}

function setMessage(element, message, state = '') {
    element.textContent = message;
    if (state) element.dataset.state = state;
    else delete element.dataset.state;
}

function showEmptyRow(tableBody, columnCount, message) {
    const row = document.createElement('tr');
    const cell = setCell(row, message);
    cell.colSpan = columnCount;
    cell.className = 'empty-state';
    tableBody.replaceChildren(row);
}

function setButtonBusy(button, busy, busyLabel) {
    if (busy) {
        if (!button.dataset.idleLabel) button.dataset.idleLabel = button.textContent;
        button.disabled = true;
        button.textContent = busyLabel;
        button.setAttribute('aria-busy', 'true');
        return;
    }
    if (button.dataset.idleLabel) {
        button.textContent = button.dataset.idleLabel;
        delete button.dataset.idleLabel;
    }
    button.removeAttribute('aria-busy');
}

function updateSelectedFile(input, label) {
    const file = input.files[0];
    label.textContent = file
        ? `${file.name} · ${(file.size / 1024).toFixed(1)} KB`
        : 'No file selected.';
    if (file) label.dataset.state = 'ready';
    else delete label.dataset.state;
    const otherInput = input === questionFileInput ? answerKeyFileInput : questionFileInput;
    const otherLabel = input === questionFileInput ? answerKeyFileName : questionsFileName;
    if (otherLabel.textContent === 'Combined file size must be 1.4 MB or smaller.') {
        const otherFile = otherInput.files[0];
        otherLabel.textContent = otherFile
            ? `${otherFile.name} · ${(otherFile.size / 1024).toFixed(1)} KB`
            : 'No file selected.';
        if (otherFile) otherLabel.dataset.state = 'ready';
        else delete otherLabel.dataset.state;
    }
    invalidatePreflight();
}

function updateUploadProgress() {
    const hasQuestionFile = Boolean(questionFileInput.files[0]);
    const hasAnswerKeyFile = Boolean(answerKeyFileInput.files[0]);
    const currentStep = uploadInProgress || preflightValid ? 3 : hasQuestionFile && hasAnswerKeyFile ? 2 : 1;
    document.querySelectorAll('[data-upload-step]').forEach((step) => {
        const stepNumber = Number(step.dataset.uploadStep);
        const state = stepNumber < currentStep || (uploadInProgress && stepNumber === currentStep)
            ? 'complete'
            : stepNumber === currentStep ? 'current' : 'upcoming';
        step.dataset.state = state;
        if (step.classList.contains('upload-step')) step.dataset.current = String(stepNumber === currentStep && !uploadInProgress);
    });
}

async function refreshWithButton(button, label, action) {
    setButtonBusy(button, true, label);
    try {
        await action();
    } finally {
        setButtonBusy(button, false);
    }
}

function assignmentRequest(assignment, action, extra = {}) {
    return {
        action,
        grade: assignment.grade,
        subjectCode: assignment.subject_code,
        section: assignment.section,
        term: assignment.term,
        ...extra,
    };
}

async function readJsonFile(input) {
    const file = input.files[0];
    if (!file) throw new Error(`Choose a file for ${input.labels[0].textContent}.`);
    try {
        return JSON.parse(await file.text());
    } catch {
        throw new Error(`${file.name} is not valid JSON.`);
    }
}

function validateQuestions(value) {
    if (!Array.isArray(value) || value.length === 0) throw new Error('Questions must be a non-empty JSON array.');
    const ids = new Set();
    value.forEach((question, index) => {
        if (!question || typeof question !== 'object' || Array.isArray(question) ||
            typeof question.id !== 'string' || !question.id.trim() || question.id !== question.id.trim() || ids.has(question.id) ||
            typeof question.question !== 'string' || !question.question.trim() ||
            !Array.isArray(question.options) || question.options.length < 2 ||
            !question.options.every(option => typeof option === 'string' && option.trim())) {
            throw new Error(`Question ${index + 1} needs a unique ID, question text, and at least two text options.`);
        }
        ids.add(question.id);
    });
    return value;
}

function validateAnswerKey(value, questions) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('Answer key must map question IDs to zero-based option indexes.');
    }
    const questionById = new Map(questions.map(question => [question.id, question]));
    const ids = Object.keys(value);
    if (ids.length !== questionById.size || ids.some(id => {
        const question = questionById.get(id);
        return !question || !Number.isInteger(value[id]) || value[id] < 0 || value[id] >= question.options.length;
    })) throw new Error('Answer key must contain one valid option index for every question ID.');
    return value;
}

async function validateSelectedFiles() {
    if (!selectedAssignment()) throw new Error('Select an assigned track first.');
    const questionFile = questionFileInput.files[0];
    const answerKeyFile = answerKeyFileInput.files[0];
    if (!questionFile) {
        questionsFileName.textContent = 'Choose a questions JSON file.';
        questionsFileName.dataset.state = 'error';
        throw new Error('Choose a questions JSON file.');
    }
    if (!answerKeyFile) {
        answerKeyFileName.textContent = 'Choose an answer key JSON file.';
        answerKeyFileName.dataset.state = 'error';
        throw new Error('Choose an answer key JSON file.');
    }
    if (questionFile.size > maxFileBytes) {
        questionsFileName.textContent = 'Questions file must be 1.4 MB or smaller.';
        questionsFileName.dataset.state = 'error';
        throw new Error('Questions file must be 1.4 MB or smaller.');
    }
    if (answerKeyFile.size > maxFileBytes) {
        answerKeyFileName.textContent = 'Answer key file must be 1.4 MB or smaller.';
        answerKeyFileName.dataset.state = 'error';
        throw new Error('Answer key file must be 1.4 MB or smaller.');
    }
    if (questionFile.size + answerKeyFile.size > maxFileBytes) {
        questionsFileName.textContent = 'Combined file size must be 1.4 MB or smaller.';
        answerKeyFileName.textContent = 'Combined file size must be 1.4 MB or smaller.';
        questionsFileName.dataset.state = 'error';
        answerKeyFileName.dataset.state = 'error';
        throw new Error('Combined files must be 1.4 MB or smaller.');
    }
    let questions;
    try {
        questions = validateQuestions(await readJsonFile(questionFileInput));
    } catch (error) {
        questionsFileName.textContent = error.message;
        questionsFileName.dataset.state = 'error';
        throw error;
    }
    let answerKey;
    try {
        answerKey = validateAnswerKey(await readJsonFile(answerKeyFileInput), questions);
    } catch (error) {
        answerKeyFileName.textContent = error.message;
        answerKeyFileName.dataset.state = 'error';
        throw error;
    }
    return { questions, answerKey };
}

function addPreviewItem(text) {
    const item = document.createElement('li');
    item.textContent = text;
    previewList.appendChild(item);
}

function invalidatePreflight() {
    preflightValid = false;
    uploadButton.disabled = true;
    filePreview.hidden = true;
    if (assignmentSelect.value) setMessage(uploadStatus, 'Validate the selected files before uploading.');
    updateUploadProgress();
}

function renderReadiness() {
    const assignment = selectedAssignment();
    updateAssignmentCardSelection();
    const enabled = Boolean(assignment);
    questionsTemplateButton.disabled = !enabled;
    answerKeyTemplateButton.disabled = !enabled;
    previewButton.disabled = !enabled;
    tosTemplateButton.disabled = !enabled;
    tosFileInput.disabled = !enabled;
    tosApprovalConfirmation.disabled = !enabled;
    saveTosButton.disabled = !enabled || !tosFileInput.files[0] || !tosApprovalConfirmation.checked;
    readinessList.replaceChildren();
    if (!assignment) {
        assignmentSummary.textContent = 'No class assigned';
        document.getElementById('overview-assignment-name').textContent = 'No class assigned';
        readinessSummary.textContent = 'No assigned tracks are available.';
        readinessSummary.dataset.state = 'error';
        readinessPanel.dataset.state = 'error';
        readinessIndicator.textContent = 'Unavailable';
        return;
    }
    const assignmentLabel = `Grade ${assignment.grade} · ${assignment.subject_name} · ${sectionName(assignment.grade, assignment.section)} · Term ${assignment.term}`;
    assignmentSummary.textContent = assignmentLabel;
    document.getElementById('overview-assignment-name').textContent = assignmentLabel;
    const checks = [
        ['Questions', assignment.readiness?.questions],
        ['Answer key', assignment.readiness?.answerKey],
        ['Class roster', assignment.readiness?.roster],
    ];
    checks.forEach(([label, exists]) => {
        const item = document.createElement('li');
        item.dataset.state = exists ? 'ready' : 'missing';
        const name = document.createElement('span');
        name.textContent = label;
        const state = document.createElement('strong');
        state.textContent = exists ? 'Ready' : 'Missing';
        item.append(name, state);
        readinessList.appendChild(item);
    });
    const allReady = checks.every(([, exists]) => exists);
    readinessSummary.textContent = allReady
        ? 'All required files are available for this assignment.'
        : 'Exam content or active students are missing from this assignment. Contact an administrator about roster updates; upload exam files in the Uploads tab.';
    readinessSummary.dataset.state = allReady ? 'success' : 'error';
    readinessPanel.dataset.state = allReady ? 'success' : 'error';
    readinessIndicator.textContent = allReady ? '✓ Ready' : 'Needs attention';
}

function downloadTemplate(kind) {
    const assignment = selectedAssignment();
    if (!assignment) return;
    const { grade, subject_code: subjectCode, section, term } = assignment;
    const questionId = `grade${grade}-${subjectCode}-${section}-term${term}-q1`;
    const template = kind === 'questions'
        ? [{ id: questionId, question: 'Replace with your question', options: ['Option A', 'Option B', 'Option C', 'Option D'] }]
        : { [questionId]: 0 };
    const blob = new Blob([`${JSON.stringify(template, null, 2)}\n`], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `grade${grade}-${subjectCode}-${section}-term${term}-${kind === 'questions' ? 'questions' : 'answer-key'}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function downloadTosTemplate() {
    const assignment = selectedAssignment();
    if (!assignment) return;
    const assignmentValue = assignmentSelect.value;
    setButtonBusy(tosTemplateButton, true, 'Preparing template...');
    try {
        const { questionIds } = await invokeSupabaseFunction(
            'teacher-workspace',
            assignmentRequest(assignment, 'tos-template')
        );
        if (assignmentValue !== assignmentSelect.value) return;
        const template = {
            schemaVersion: 1,
            sourceTitle: 'Replace with the approved TOS title',
            sourceReference: '',
            cognitiveLevels: [],
            competencies: [],
            itemMappings: questionIds.map(questionId => ({
                questionId,
                competencyId: '',
                cognitiveLevelId: '',
            })),
        };
        const blob = new Blob([`${JSON.stringify(template, null, 2)}\n`], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `grade${assignment.grade}-${assignment.subject_code}-${assignment.section}-term${assignment.term}-tos-template.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setMessage(tosStatus, `Prepared a TOS template with ${questionIds.length} current question ID(s). Add source levels, competencies, targets, and mappings.`, 'success');
    } catch (error) {
        setMessage(tosStatus, error.message || 'Could not prepare the TOS template.', 'error');
    } finally {
        setButtonBusy(tosTemplateButton, false);
        tosTemplateButton.disabled = !selectedAssignment();
    }
}

async function saveTosBlueprint() {
    const assignment = selectedAssignment();
    const file = tosFileInput.files[0];
    if (!assignment || !file) {
        setMessage(tosStatus, 'Choose an assigned class and a TOS JSON file.', 'error');
        return;
    }
    if (!tosApprovalConfirmation.checked) {
        setMessage(tosStatus, 'Confirm the TOS is approved for the selected assignment.', 'error');
        return;
    }
    if (file.size > maxFileBytes) {
        setMessage(tosStatus, 'TOS JSON must be 1.4 MB or smaller.', 'error');
        return;
    }
    let tos;
    try {
        tos = JSON.parse(await file.text());
    } catch {
        setMessage(tosStatus, `${file.name} is not valid JSON.`, 'error');
        return;
    }

    setButtonBusy(saveTosButton, true, 'Validating and saving...');
    setMessage(tosStatus, 'Checking TOS mappings against the current exam version...');
    try {
        const result = await invokeSupabaseFunction(
            'teacher-workspace',
            assignmentRequest(assignment, 'save-tos', {
                tos,
                approvedSourceConfirmed: true,
            })
        );
        setMessage(
            tosStatus,
            `Saved "${result.sourceTitle}" for ${result.mappedItemCount} mapped item(s), content version ${result.contentVersion.slice(0, 12)}. Run Item Analysis to see the TOS comparison.`,
            'success'
        );
        invalidateItemAnalysis('TOS updated. Run item analysis again to refresh the report and exports.');
    } catch (error) {
        setMessage(tosStatus, error.message || 'Could not save the TOS.', 'error');
    } finally {
        setButtonBusy(saveTosButton, false);
        saveTosButton.disabled = !selectedAssignment() || !tosFileInput.files[0];
    }
}

function setCell(row, value) {
    const cell = document.createElement('td');
    cell.textContent = String(value ?? '');
    row.appendChild(cell);
    return cell;
}

function scorePercent(result) {
    if (!Number.isFinite(result.total) || result.total <= 0 || !Number.isFinite(result.score)) return 0;
    return Math.max(0, Math.min(100, Math.round(result.score / result.total * 100)));
}

function appendScoreCell(row, result) {
    const percent = scorePercent(result);
    const cell = setCell(row, '');
    cell.className = 'score-cell';
    cell.dataset.band = percent >= 80 ? 'high' : percent >= 60 ? 'middle' : 'low';
    const value = document.createElement('span');
    value.className = 'score-value';
    value.textContent = `${result.score} / ${result.total} (${percent}%)`;
    const meter = document.createElement('span');
    meter.className = 'score-meter';
    meter.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('span');
    fill.style.width = `${percent}%`;
    meter.appendChild(fill);
    const band = document.createElement('span');
    band.className = 'score-band';
    band.textContent = percent >= 80 ? '80% or above' : percent >= 60 ? '60–79%' : 'Below 60%';
    cell.append(value, meter, band);
}

async function loadResults() {
    const assignment = selectedAssignment();
    if (!assignment) return;
    const selectedMode = resultsModeInputs.find(input => input.checked)?.value || 'official';
    setMessage(resultsStatus, 'Loading results for this assigned class...', 'loading');
    resultsTableBody.setAttribute('aria-busy', 'true');
    try {
        const response = await invokeSupabaseFunction('teacher-workspace', assignmentRequest(assignment, 'results', { mode: selectedMode }));
        currentResults = response.results || [];
        resultsCount.textContent = `${currentResults.length} attempt(s) in this view${currentResults.length === 1000 ? ' · maximum returned is 1,000' : ''}.`;
        if (!currentResults.length) {
            showEmptyRow(resultsTableBody, 5, 'No results match this assignment and assessment mode yet.');
            setMessage(resultsStatus, 'Try another assessment mode or refresh after students submit.');
            return;
        }
        resultsTableBody.replaceChildren();
        currentResults.forEach((result) => {
            const row = document.createElement('tr');
            setCell(row, result.student_id_number || result.student_id).className = 'student-id-cell';
            setCell(row, result.student_name);
            const modeCell = setCell(row, result.assessment_mode === 'self-check' ? 'Self-Check' : 'Official');
            const modeBadge = document.createElement('span');
            modeBadge.className = 'mode-badge';
            modeBadge.dataset.mode = result.assessment_mode === 'self-check' ? 'self-check' : 'official';
            modeBadge.textContent = result.assessment_mode === 'self-check' ? 'Self-Check' : 'Official';
            modeCell.replaceChildren(modeBadge);
            appendScoreCell(row, result);
            setCell(row, Number.isNaN(Date.parse(result.submitted_at)) ? 'Date unavailable' : new Date(result.submitted_at).toLocaleString());
            resultsTableBody.appendChild(row);
        });
        setMessage(resultsStatus, `${currentResults.length} attempt(s) shown for this assignment. Results are limited to your assigned class.`);
    } catch (error) {
        currentResults = [];
        resultsCount.textContent = '';
        showEmptyRow(resultsTableBody, 5, 'Results could not be loaded.');
        setMessage(resultsStatus, error.message || 'Could not load results for this assignment.', 'error');
    } finally {
        resultsTableBody.removeAttribute('aria-busy');
    }
}

function exportResults() {
    const assignment = selectedAssignment();
    if (!assignment || !currentResults.length) {
        setMessage(resultsStatus, 'There are no loaded results to export.');
        return;
    }
    const data = currentResults.map(result => ({
        'Student ID Number': result.student_id_number || result.student_id,
        'Student Name': result.student_name,
        'Assessment Mode': result.assessment_mode,
        'Score': result.score,
        'Total': result.total,
        'Percentage': result.total ? `${Math.round(result.score / result.total * 100)}%` : '0%',
        'Submitted': new Date(result.submitted_at).toLocaleString(),
    }));
    const exportButton = document.getElementById('export-results-button');
    setButtonBusy(exportButton, true, 'Preparing file...');
    try {
        const workbook = XLSX.utils.book_new();
        const sheet = XLSX.utils.json_to_sheet(data);
        XLSX.utils.book_append_sheet(workbook, sheet, `grade${assignment.grade}-${assignment.section}`.slice(0, 31));
        XLSX.writeFile(workbook, `grade${assignment.grade}-${assignment.subject_code}-${assignment.section}-term${assignment.term}-results.xlsx`);
        setMessage(resultsStatus, `Downloaded ${data.length} result(s).`, 'success');
    } catch (error) {
        setMessage(resultsStatus, error.message || 'Could not export results.', 'error');
    } finally {
        setButtonBusy(exportButton, false);
    }
}

function invalidateItemAnalysis(message = '') {
    itemAnalysisRequestId += 1;
    latestItemAnalysis = null;
    setButtonBusy(runItemAnalysisButton, false);
    runItemAnalysisButton.disabled = !selectedAssignment();
    exportItemAnalysisCsvButton.disabled = true;
    exportItemAnalysisXlsxButton.disabled = true;
    itemAnalysisSummary.replaceChildren();
    itemAnalysisReports.replaceChildren();
    if (message) setMessage(itemAnalysisStatus, message);
}

function itemAnalysisThresholds() {
    const values = Object.fromEntries(
        Object.entries(itemAnalysisThresholdInputs).map(([key, input]) => [key, Number(input.value)])
    );
    if (!Object.values(itemAnalysisThresholdInputs).every(input => input.reportValidity()) ||
        values.difficultyMax < values.difficultyMin) {
        if (values.difficultyMax < values.difficultyMin) {
            itemAnalysisThresholdInputs.difficultyMax.setCustomValidity('Maximum difficulty must be at least the minimum.');
            itemAnalysisThresholdInputs.difficultyMax.reportValidity();
            itemAnalysisThresholdInputs.difficultyMax.setCustomValidity('');
        }
        return null;
    }
    return values;
}

function createItemAnalysisCell(value, tagName = 'td') {
    const cell = document.createElement(tagName);
    if (value instanceof Node) cell.appendChild(value);
    else cell.textContent = String(value ?? '');
    return cell;
}

function createItemAnalysisTable(headers, rows) {
    const table = document.createElement('table');
    table.className = 'workspace-table';
    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    headers.forEach(header => headerRow.appendChild(createItemAnalysisCell(header, 'th')));
    thead.appendChild(headerRow);
    table.appendChild(thead);
    const tbody = document.createElement('tbody');
    rows.forEach(values => {
        const row = document.createElement('tr');
        values.forEach(value => row.appendChild(createItemAnalysisCell(value)));
        tbody.appendChild(row);
    });
    table.appendChild(tbody);
    return table;
}

function addItemAnalysisSummary(label, value) {
    const card = document.createElement('div');
    card.className = 'summary-item';
    const heading = document.createElement('strong');
    heading.textContent = value;
    const caption = document.createElement('span');
    caption.textContent = label;
    card.append(heading, caption);
    itemAnalysisSummary.appendChild(card);
}

function itemAnalysisOptionCounts(item) {
    return item.options.map((_, index) =>
        `${String.fromCharCode(65 + index)}${index === item.correctIndex ? ' (key)' : ''}: ${item.optionCounts[index]}`
    ).join(' · ');
}

function decisionActionLabel(decision) {
    return {
        retain: 'Retain',
        revise: 'Revise',
        investigate_key: 'Investigate answer key',
        reteach_competency: 'Reteach competency',
    }[decision] || decision;
}

function decisionDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function nextDecisionOutcome(report, decision) {
    const decisionTime = Date.parse(decision.created_at);
    const nextVersion = report.versions.find(version =>
        version.version !== decision.content_version &&
        version.firstSubmittedAt &&
        Date.parse(version.firstSubmittedAt) > decisionTime
    );
    if (!nextVersion) return 'No later administration is recorded yet.';

    if (decision.target_type === 'item') {
        const previousVersion = report.versions.find(version =>
            version.version === decision.content_version
        );
        const previousItem = previousVersion?.items.find(item =>
            item.questionId === decision.target_id
        );
        const nextItem = nextVersion.items.find(item =>
            item.questionId === decision.target_id
        );
        if (!nextItem) return `Not present in next exam version ${nextVersion.version.slice(0, 12)}.`;
        const changed = previousItem && (
            previousItem.questionText !== nextItem.questionText ||
            previousItem.competency !== nextItem.competency ||
            previousItem.correctIndex !== nextItem.correctIndex ||
            JSON.stringify(previousItem.options) !== JSON.stringify(nextItem.options)
        );
        const changeStatus = previousItem
            ? `item ${changed ? 'changed' : 'unchanged'}`
            : 'origin version unavailable for comparison';
        const discrimination = nextItem.discrimination === null
            ? `D unavailable (${nextItem.discriminationStatus})`
            : `D ${nextItem.discrimination.toFixed(2)}`;
        return `Next version ${nextVersion.version.slice(0, 12)}: ${nextItem.responseCount} responses, difficulty ${nextItem.difficulty.toFixed(1)}%, ${discrimination}; ${changeStatus}.`;
    }

    let nextCompetency;
    if (decision.target_id.startsWith('topic:')) {
        const name = decision.target_id.slice('topic:'.length);
        nextCompetency = nextVersion.competencies.find(item => item.name === name);
    } else if (decision.target_id.startsWith('tos:')) {
        const id = decision.target_id.slice('tos:'.length);
        nextCompetency = nextVersion.tos?.competencies.find(item => item.id === id);
    }
    if (!nextCompetency) return `No matching competency data in next exam version ${nextVersion.version.slice(0, 12)}.`;
    return `Next version ${nextVersion.version.slice(0, 12)}: ${nextCompetency.responseCount} responses, MPS ${nextCompetency.mps === null ? 'N/A' : `${nextCompetency.mps.toFixed(1)}%`}.`;
}

function createDecisionHistoryCell(report, targetType, targetId, contentVersion) {
    const details = document.createElement('details');
    details.className = 'decision-history';
    const history = (report.decisions || []).filter(decision =>
        decision.target_type === targetType &&
        decision.target_id === targetId &&
        decision.content_version === contentVersion
    );
    const summary = document.createElement('summary');
    summary.textContent = `Decision history (${history.length}) · add follow-up`;
    details.appendChild(summary);

    if (history.length) {
        const entries = document.createElement('div');
        entries.className = 'decision-history-list';
        history.forEach(decision => {
            const entry = document.createElement('article');
            entry.className = 'decision-history-entry';
            const heading = document.createElement('strong');
            const creator = decision.created_by === currentUserId
                ? 'You'
                : `Teacher ${decision.created_by.slice(0, 8)}`;
            heading.textContent = `${decisionActionLabel(decision.decision)} · ${decisionDate(decision.created_at)} · ${creator}`;
            entry.appendChild(heading);
            if (decision.note) {
                const note = document.createElement('p');
                note.textContent = decision.note;
                entry.appendChild(note);
            }
            const outcome = document.createElement('p');
            outcome.className = 'analysis-note';
            outcome.textContent = nextDecisionOutcome(report, decision);
            entry.appendChild(outcome);
            entries.appendChild(entry);
        });
        details.appendChild(entries);
    }

    const form = document.createElement('form');
    form.className = 'decision-entry-form';
    form.dataset.decisionForm = 'true';
    form.dataset.targetType = targetType;
    form.dataset.targetId = targetId;
    form.dataset.contentVersion = contentVersion;
    form.dataset.mode = latestItemAnalysis?.mode || 'official';
    const actionLabel = document.createElement('label');
    actionLabel.textContent = 'Teacher decision';
    const action = document.createElement('select');
    action.name = 'decision';
    action.required = true;
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choose a decision';
    placeholder.disabled = true;
    placeholder.selected = true;
    action.appendChild(placeholder);
    const actionOptions = targetType === 'item'
        ? [['retain', 'Retain'], ['revise', 'Revise'], ['investigate_key', 'Investigate answer key']]
        : [['reteach_competency', 'Reteach competency']];
    actionOptions.forEach(([value, label]) => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = label;
        action.appendChild(option);
    });
    actionLabel.appendChild(action);
    form.appendChild(actionLabel);

    const noteLabel = document.createElement('label');
    noteLabel.textContent = 'Optional note / instructional follow-up';
    const note = document.createElement('textarea');
    note.name = 'note';
    note.maxLength = 1000;
    note.rows = 2;
    note.placeholder = 'Record the reason or what changed; do not include student names or IDs.';
    noteLabel.appendChild(note);
    form.appendChild(noteLabel);

    const saveButton = document.createElement('button');
    saveButton.className = 'inline-action';
    saveButton.type = 'submit';
    saveButton.textContent = 'Save decision';
    form.appendChild(saveButton);
    details.appendChild(form);
    return details;
}

async function submitItemDecisionForm(event) {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !form.dataset.decisionForm) return;
    event.preventDefault();
    const latest = latestItemAnalysis;
    if (!latest || latest.assignmentValue !== assignmentSelect.value) {
        setMessage(itemAnalysisStatus, 'The assignment changed. Run item analysis again before recording a decision.', 'error');
        return;
    }
    const button = form.querySelector('button[type="submit"]');
    const formData = new FormData(form);
    if (!formData.get('decision')) {
        setMessage(itemAnalysisStatus, 'Choose a decision before saving.', 'error');
        return;
    }
    button.disabled = true;
    try {
        await invokeSupabaseFunction('teacher-workspace', assignmentRequest(latest.assignment, 'save-item-decision', {
            mode: latest.mode,
            contentVersion: form.dataset.contentVersion,
            targetType: form.dataset.targetType,
            targetId: form.dataset.targetId,
            decision: formData.get('decision'),
            note: formData.get('note'),
        }));
        setMessage(itemAnalysisStatus, 'Decision saved. Refreshing the history...', 'loading');
        await loadItemAnalysis();
    } catch (error) {
        setMessage(itemAnalysisStatus, error.message || 'Could not save this decision.', 'error');
        if (button.isConnected) button.disabled = false;
    }
}

function formatTosPercent(value) {
    return value === null ? 'N/A' : `${value.toFixed(1)}%`;
}

function renderTosComparison(container, title, tos, decisionContext = null) {
    const section = document.createElement('section');
    section.className = 'analysis-version';
    const heading = document.createElement('h3');
    heading.textContent = title;
    section.appendChild(heading);
    const source = document.createElement('p');
    source.className = 'analysis-note';
    source.textContent = `Source: ${tos.sourceTitle}${tos.sourceReference ? ` · ${tos.sourceReference}` : ''}. Planned ${tos.plannedItemCount} item(s); mapped ${tos.actualItemCount}; difference ${tos.totalItemDifference}. Least-learned flags require at least ${tos.evidenceMinimums.items} mapped items and ${tos.evidenceMinimums.responses} logged responses per competency; this is a local screening rule, not a DepEd standard.`;
    section.appendChild(source);

    const competencyHeading = document.createElement('h4');
    competencyHeading.textContent = 'Competency alignment';
    section.appendChild(competencyHeading);
    const competencyRows = tos.competencies.map(item => [
        item.code || '',
        item.title,
        item.plannedItemCount,
        item.actualItemCount,
        item.itemDifference,
        `${item.plannedWeightPercentage.toFixed(1)}%`,
        `${item.actualWeightPercentage.toFixed(1)}%`,
        item.responseCount,
        formatTosPercent(item.mps),
        item.evidenceStatus,
        item.leastLearned ? 'Least learned' : item.evidenceSufficient ? 'At/above threshold' : 'Not flagged',
        decisionContext
            ? createDecisionHistoryCell(decisionContext.report, 'competency', `tos:${item.id}`, decisionContext.version.version)
            : '',
    ]);
    const competencyTable = document.createElement('div');
    competencyTable.className = 'workspace-table-wrap';
    competencyTable.appendChild(createItemAnalysisTable(
        decisionContext
            ? ['Code', 'Competency', 'Planned items', 'Mapped items', 'Difference', 'Planned weight', 'Actual weight', 'Responses', 'MPS', 'Evidence', 'Flag', 'Teacher decision / history']
            : ['Code', 'Competency', 'Planned items', 'Mapped items', 'Difference', 'Planned weight', 'Actual weight', 'Responses', 'MPS', 'Evidence', 'Flag'],
        competencyRows
    ));
    section.appendChild(competencyTable);

    const levelHeading = document.createElement('h4');
    levelHeading.textContent = 'Cognitive-level alignment';
    section.appendChild(levelHeading);
    const levelRows = tos.cognitiveLevels.map(level => [
        level.label,
        level.plannedItemCount,
        level.actualItemCount,
        level.itemDifference,
        level.responseCount,
        formatTosPercent(level.mps),
    ]);
    const levelTable = document.createElement('div');
    levelTable.className = 'workspace-table-wrap';
    levelTable.appendChild(createItemAnalysisTable(
        ['Cognitive level', 'Planned items', 'Mapped items', 'Difference', 'Responses', 'MPS'],
        levelRows
    ));
    section.appendChild(levelTable);
    container.appendChild(section);
}

function renderItemAnalysis(report) {
    itemAnalysisSummary.replaceChildren();
    itemAnalysisReports.replaceChildren();
    addItemAnalysisSummary('Submitted attempts', String(report.resultCount));
    addItemAnalysisSummary('Overall MPS', report.overallMps === null ? 'N/A' : `${report.overallMps.toFixed(1)}%`);
    addItemAnalysisSummary('Complete item-log coverage', `${report.coveragePercentage.toFixed(1)}%`);
    addItemAnalysisSummary('Attempts without complete item logs', String(report.unloggedResults));

    if (report.unloggedResults > 0) {
        const note = document.createElement('p');
        note.className = 'analysis-note';
        note.textContent = 'Earlier results and incomplete logs can contribute to overall MPS, but are excluded from item-level metrics.';
        itemAnalysisReports.appendChild(note);
    }
    if (report.currentTos) {
        if (report.currentTos.blueprint) {
            const currentVersion = report.versions.find(version =>
                version.version === report.currentTos.contentVersion
            );
            renderTosComparison(
                itemAnalysisReports,
                `Current exam TOS · ${report.currentTos.contentVersion.slice(0, 12)}`,
                report.currentTos.blueprint,
                currentVersion ? { report, version: currentVersion } : null
            );
        } else {
            const note = document.createElement('p');
            note.className = 'analysis-note';
            note.textContent = `No TOS has been saved for current exam version ${report.currentTos.contentVersion.slice(0, 12)}.`;
            itemAnalysisReports.appendChild(note);
        }
    }
    if (report.resultCount === 0) {
        const note = document.createElement('p');
        note.className = 'analysis-note';
        note.textContent = 'No results match this assignment and assessment mode.';
        itemAnalysisReports.appendChild(note);
        return;
    }
    if (!report.versions.length) {
        const note = document.createElement('p');
        note.className = 'analysis-note';
        note.textContent = 'No complete per-item response logs are available for this assignment yet.';
        itemAnalysisReports.appendChild(note);
        return;
    }

    report.versions.forEach(version => {
        const card = document.createElement('section');
        card.className = 'analysis-version';
        const heading = document.createElement('h3');
        heading.textContent = `Exam version ${version.version.slice(0, 12)} · ${version.attempts} logged attempts · MPS ${version.mps.toFixed(1)}%`;
        card.appendChild(heading);
        const thresholds = report.thresholds;
        const method = document.createElement('p');
        method.className = 'analysis-note';
        method.textContent = `Difficulty range ${thresholds.difficultyMin}–${thresholds.difficultyMax}%; D minimum ${thresholds.discriminationMin.toFixed(2)}; least-learned competency MPS below ${thresholds.competencyMpsMin}%; upper/lower groups target ${report.upperLowerGroupPercent}% each with cutoff ties included; D is unavailable when groups overlap or are below the minimum size of ${thresholds.groupSizeMin}.`;
        card.appendChild(method);
        if (version.tos && version.version !== report.currentTos?.contentVersion) {
            renderTosComparison(
                card,
                `TOS mapping for this exam version · ${version.version.slice(0, 12)}`,
                version.tos,
                { report, version }
            );
        }

        if (version.competencies.length) {
            const competencyHeading = document.createElement('h4');
            competencyHeading.textContent = 'Competency summary';
            card.appendChild(competencyHeading);
            const competencyRows = version.competencies.map(item => [
                item.name,
                item.itemCount,
                item.responseCount,
                `${item.mps.toFixed(1)}%`,
                item.leastLearned ? 'Least learned' : 'At/above threshold',
                createDecisionHistoryCell(report, 'competency', `topic:${item.name}`, version.version),
            ]);
            const competencyTable = document.createElement('div');
            competencyTable.className = 'workspace-table-wrap';
            competencyTable.appendChild(createItemAnalysisTable(
                ['Competency / topic', 'Items', 'Responses', 'MPS', 'Flag', 'Teacher decision / history'],
                competencyRows
            ));
            card.appendChild(competencyTable);
        } else {
            const note = document.createElement('p');
            note.className = 'analysis-note';
            note.textContent = 'This exam version has no competency/topic tags; item-level analysis is still available.';
            card.appendChild(note);
        }

        const itemHeading = document.createElement('h4');
        itemHeading.textContent = 'Item breakdown';
        card.appendChild(itemHeading);
        const tosItemByQuestion = new Map(
            (version.tos?.items || []).map(item => [item.questionId, item])
        );
        const itemRows = version.items.map(item => [
            item.questionId,
            item.competency || 'Not mapped',
            tosItemByQuestion.get(item.questionId)?.competencyTitle || 'Not mapped',
            tosItemByQuestion.get(item.questionId)?.cognitiveLevelLabel || 'Not mapped',
            item.questionText,
            `${item.correctCount}/${item.responseCount} (${item.difficulty.toFixed(1)}%)`,
            `${item.upperCorrect}/${item.upperGroupSize}`,
            `${item.lowerCorrect}/${item.lowerGroupSize}`,
            item.discrimination === null ? `N/A (${item.discriminationStatus})` : item.discrimination.toFixed(2),
            `${item.omittedCount} (${item.omitRate.toFixed(1)}%)`,
            itemAnalysisOptionCounts(item),
            item.leastLearned ? 'Least learned' : '',
            item.action,
            item.actionReason,
            createDecisionHistoryCell(report, 'item', item.questionId, version.version),
        ]);
        const itemTable = document.createElement('div');
        itemTable.className = 'workspace-table-wrap';
        itemTable.appendChild(createItemAnalysisTable(
            ['Item ID', 'Competency/topic', 'TOS competency', 'Cognitive level', 'Question', 'Correct / difficulty', 'Upper correct', 'Lower correct', 'D', 'Omitted', 'Option counts', 'Flag', 'Action', 'Reason / next check', 'Teacher decision / history'],
            itemRows
        ));
        card.appendChild(itemTable);
        itemAnalysisReports.appendChild(card);
    });
}

async function loadItemAnalysis() {
    const assignment = selectedAssignment();
    if (!assignment) {
        invalidateItemAnalysis('Choose an assigned class to run item analysis.');
        return;
    }
    const thresholds = itemAnalysisThresholds();
    if (!thresholds) return;
    const mode = itemAnalysisModeInputs.find(input => input.checked)?.value || 'official';
    const requestId = ++itemAnalysisRequestId;
    const assignmentValue = assignmentSelect.value;
    latestItemAnalysis = null;
    exportItemAnalysisCsvButton.disabled = true;
    exportItemAnalysisXlsxButton.disabled = true;
    setButtonBusy(runItemAnalysisButton, true, 'Analyzing...');
    setMessage(itemAnalysisStatus, 'Calculating assignment item analysis...', 'loading');
    itemAnalysisSummary.replaceChildren();
    itemAnalysisReports.replaceChildren();
    try {
        const response = await invokeSupabaseFunction('teacher-workspace', assignmentRequest(assignment, 'item-analysis', {
            mode,
            ...thresholds,
        }));
        if (requestId !== itemAnalysisRequestId || assignmentValue !== assignmentSelect.value) return;
        latestItemAnalysis = {
            report: response,
            assignment: { ...assignment },
            assignmentValue,
            mode,
        };
        renderItemAnalysis(response);
        exportItemAnalysisCsvButton.disabled = false;
        exportItemAnalysisXlsxButton.disabled = false;
        setMessage(itemAnalysisStatus, 'Analysis complete. Retain/revise/review suggestions are decision aids; check negative-D items for key or ambiguity issues before acting.', 'success');
    } catch (error) {
        if (requestId !== itemAnalysisRequestId) return;
        latestItemAnalysis = null;
        setMessage(itemAnalysisStatus, error.message || 'Could not calculate item analysis.', 'error');
    } finally {
        if (requestId === itemAnalysisRequestId) {
            setButtonBusy(runItemAnalysisButton, false);
            runItemAnalysisButton.disabled = !selectedAssignment();
        }
    }
}

function safeSpreadsheetText(value) {
    const text = String(value ?? '');
    return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

function itemAnalysisTosReports(report) {
    const reports = new Map();
    report.versions.forEach(version => {
        if (version.tos) reports.set(version.version, version.tos);
    });
    if (report.currentTos?.blueprint) {
        reports.set(report.currentTos.contentVersion, report.currentTos.blueprint);
    }
    return [...reports.entries()].map(([contentVersion, blueprint]) => ({
        contentVersion,
        blueprint,
    }));
}

function itemAnalysisExportRows(data) {
    const { report, assignment, mode } = data;
    const thresholdSummary = [
        `Difficulty ${report.thresholds.difficultyMin}-${report.thresholds.difficultyMax}%`,
        `D minimum ${report.thresholds.discriminationMin}`,
        `Competency MPS minimum ${report.thresholds.competencyMpsMin}%`,
        `Upper/lower groups ${report.upperLowerGroupPercent}%`,
        'Cutoff ties included; D suppressed for overlap or undersized groups',
        `Minimum group size ${report.thresholds.groupSizeMin}`,
        'TOS competency evidence minimum: 2 mapped items and 10 logged responses (local screening rule)',
        'Configurable local screening settings; not DepEd-mandated cutoffs',
    ].join('; ');
    const common = {
        Grade: assignment.grade,
        Subject: assignment.subject_name || assignment.subject_code,
        'Subject code': assignment.subject_code,
        Section: sectionName(assignment.grade, assignment.section),
        Term: assignment.term,
        Mode: mode,
        'Overall attempts': report.resultCount,
        'Overall MPS (%)': report.overallMps === null ? '' : report.overallMps.toFixed(2),
        'Item-log coverage (%)': report.coveragePercentage.toFixed(2),
        'Attempts without item logs': report.unloggedResults,
        'Current TOS source': report.currentTos?.blueprint?.sourceTitle || '',
        'Current TOS version': report.currentTos?.contentVersion || '',
        'Report thresholds': thresholdSummary,
    };
    const rows = [{ 'Record type': 'Summary', ...common }];
    itemAnalysisTosReports(report).forEach(({ contentVersion, blueprint }) => {
        rows.push({
            'Record type': 'TOS summary',
            ...common,
            'TOS content version': contentVersion,
            'TOS source': blueprint.sourceTitle,
            'TOS source reference': blueprint.sourceReference || '',
            'TOS planned items': blueprint.plannedItemCount,
            'TOS mapped items': blueprint.actualItemCount,
            'TOS item difference': blueprint.totalItemDifference,
        });
        blueprint.competencies.forEach(item => rows.push({
            'Record type': 'TOS competency',
            ...common,
            'TOS content version': contentVersion,
            'TOS competency code': item.code || '',
            'TOS competency': item.title,
            'TOS planned items': item.plannedItemCount,
            'TOS mapped items': item.actualItemCount,
            'TOS item difference': item.itemDifference,
            'TOS planned weight (%)': item.plannedWeightPercentage.toFixed(2),
            'TOS actual weight (%)': item.actualWeightPercentage.toFixed(2),
            'TOS response count': item.responseCount,
            'TOS MPS (%)': item.mps === null ? '' : item.mps.toFixed(2),
            'TOS evidence': item.evidenceStatus,
            Flag: item.leastLearned ? 'Least learned' : item.evidenceSufficient ? 'At/above threshold' : 'Not flagged',
        }));
        blueprint.cognitiveLevels.forEach(level => rows.push({
            'Record type': 'TOS cognitive level',
            ...common,
            'TOS content version': contentVersion,
            'TOS cognitive level': level.label,
            'TOS planned items': level.plannedItemCount,
            'TOS mapped items': level.actualItemCount,
            'TOS item difference': level.itemDifference,
            'TOS response count': level.responseCount,
            'TOS MPS (%)': level.mps === null ? '' : level.mps.toFixed(2),
        }));
    });
    report.versions.forEach(version => {
        const tosItemByQuestion = new Map(
            (version.tos?.items || []).map(item => [item.questionId, item])
        );
        version.items.forEach(item => rows.push({
            'Record type': 'Item',
            ...common,
            'Content version': version.version,
            'Version attempts': version.attempts,
            'Version MPS (%)': version.mps.toFixed(2),
            'Item ID': item.questionId,
            'Competency/topic': item.competency || 'Not mapped',
            'TOS competency code': tosItemByQuestion.get(item.questionId)?.competencyCode || '',
            'TOS competency': tosItemByQuestion.get(item.questionId)?.competencyTitle || '',
            'TOS cognitive level': tosItemByQuestion.get(item.questionId)?.cognitiveLevelLabel || '',
            Question: item.questionText,
            'Correct count': item.correctCount,
            'Response count': item.responseCount,
            'Difficulty (%)': item.difficulty.toFixed(2),
            'Upper correct': item.upperCorrect,
            'Upper group size': item.upperGroupSize,
            'Lower correct': item.lowerCorrect,
            'Lower group size': item.lowerGroupSize,
            'Discrimination index': item.discrimination === null ? `N/A (${item.discriminationStatus})` : item.discrimination.toFixed(3),
            Omissions: item.omittedCount,
            'Omission rate (%)': item.omitRate.toFixed(2),
            'Option counts': itemAnalysisOptionCounts(item),
            Flag: item.leastLearned ? 'Least learned' : '',
            Action: item.action,
            'Action reason': item.actionReason,
        }));
        version.competencies.forEach(item => rows.push({
            'Record type': 'Competency',
            ...common,
            'Content version': version.version,
            'Version attempts': version.attempts,
            'Version MPS (%)': version.mps.toFixed(2),
            'Competency/topic': item.name,
            'Items in competency': item.itemCount,
            'Correct count': item.correctCount,
            'Response count': item.responseCount,
            'Competency MPS (%)': item.mps.toFixed(2),
            Flag: item.leastLearned ? 'Least learned' : 'At/above threshold',
            Action: item.leastLearned ? 'Review teaching plan' : '',
        }));
    });
    (report.decisions || []).forEach(decision => rows.push({
        'Record type': 'Teacher decision',
        ...common,
        Section: sectionName(assignment.grade, decision.section),
        'Content version': decision.content_version,
        'Decision scope': decision.target_type,
        'Decision target': decision.target_label,
        'Decision ID': decision.id,
        'Teacher decision': decisionActionLabel(decision.decision),
        'Decision note / follow-up': decision.note || '',
        'Recorded by account': decision.created_by,
        'Decision date': decision.created_at,
        'Next administration outcome': nextDecisionOutcome(report, decision),
    }));
    return rows;
}

function analysisFilename(data, extension) {
    const { assignment, mode } = data;
    return `item-analysis-g${assignment.grade}-${assignment.subject_code}-${assignment.section}-t${assignment.term}-${mode}.${extension}`;
}

function exportItemAnalysisCsv() {
    if (!latestItemAnalysis) return;
    const rows = itemAnalysisExportRows(latestItemAnalysis);
    const headers = [
        'Record type', 'Grade', 'Subject', 'Subject code', 'Section', 'Term', 'Mode',
        'Overall attempts', 'Overall MPS (%)', 'Item-log coverage (%)', 'Attempts without item logs',
        'Current TOS source', 'Current TOS version', 'TOS content version', 'TOS source', 'TOS source reference',
        'TOS competency code', 'TOS competency', 'TOS cognitive level', 'TOS planned items',
        'TOS mapped items', 'TOS item difference', 'TOS planned weight (%)', 'TOS actual weight (%)',
        'TOS response count', 'TOS MPS (%)', 'TOS evidence', 'Content version',
        'Version attempts', 'Version MPS (%)', 'Item ID', 'Competency/topic',
        'Question', 'Correct count', 'Response count', 'Difficulty (%)', 'Upper correct',
        'Upper group size', 'Lower correct', 'Lower group size', 'Discrimination index',
        'Omissions', 'Omission rate (%)', 'Option counts', 'Flag', 'Items in competency',
        'Competency MPS (%)', 'Action', 'Action reason', 'Report thresholds',
        'Decision scope', 'Decision target', 'Decision ID', 'Teacher decision',
        'Decision note / follow-up', 'Recorded by account', 'Decision date',
        'Next administration outcome',
    ];
    const csvCell = value => `"${safeSpreadsheetText(value).replace(/"/g, '""')}"`;
    const csv = [
        headers.map(csvCell).join(','),
        ...rows.map(row => headers.map(header => csvCell(row[header])).join(',')),
    ].join('\r\n');
    const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = analysisFilename(latestItemAnalysis, 'csv');
    link.click();
    URL.revokeObjectURL(url);
}

function exportItemAnalysisExcel() {
    if (!latestItemAnalysis) return;
    const data = latestItemAnalysis;
    const { report, assignment, mode } = data;
    const safeRows = rows => rows.map(row => Object.fromEntries(
        Object.entries(row).map(([key, value]) => [key, typeof value === 'string' ? safeSpreadsheetText(value) : value])
    ));
    const summaryRows = [
        { Metric: 'Grade', Value: assignment.grade },
        { Metric: 'Subject', Value: assignment.subject_name || assignment.subject_code },
        { Metric: 'Subject code', Value: assignment.subject_code },
        { Metric: 'Section', Value: sectionName(assignment.grade, assignment.section) },
        { Metric: 'Term', Value: assignment.term },
        { Metric: 'Assessment mode', Value: mode },
        { Metric: 'Submitted attempts', Value: report.resultCount },
        { Metric: 'Overall MPS (%)', Value: report.overallMps === null ? 'N/A' : report.overallMps.toFixed(2) },
        { Metric: 'Complete item-log coverage (%)', Value: report.coveragePercentage.toFixed(2) },
        { Metric: 'Attempts without item logs', Value: report.unloggedResults },
        { Metric: 'Upper/lower group split (%)', Value: report.upperLowerGroupPercent },
        { Metric: 'Discrimination tie handling', Value: 'Cutoff ties included; D unavailable for overlapping or undersized groups' },
        { Metric: 'Difficulty formula', Value: 'Correct responses / logged item responses x 100; higher means easier' },
        { Metric: 'Discrimination formula', Value: 'Upper-group proportion correct minus lower-group proportion correct' },
        { Metric: 'MPS formula', Value: 'Mean of submitted attempt percentage scores' },
        { Metric: 'Threshold status', Value: 'Configurable local screening settings; not DepEd-mandated cutoffs' },
        { Metric: 'Difficulty range (%)', Value: `${report.thresholds.difficultyMin}-${report.thresholds.difficultyMax}` },
        { Metric: 'Minimum discrimination index', Value: report.thresholds.discriminationMin },
        { Metric: 'Least-learned competency MPS (%)', Value: report.thresholds.competencyMpsMin },
        { Metric: 'Minimum upper/lower group size', Value: report.thresholds.groupSizeMin },
        { Metric: 'Current TOS source', Value: report.currentTos?.blueprint?.sourceTitle || 'Not uploaded' },
        { Metric: 'Current TOS version', Value: report.currentTos?.contentVersion || 'N/A' },
        { Metric: 'TOS competency evidence minimum', Value: '2 mapped items and 10 logged responses; local screening rule' },
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(safeRows(summaryRows)), 'Summary');
    itemAnalysisTosReports(report).forEach(({ contentVersion, blueprint }, index) => {
        const suffix = index + 1;
        const competencyRows = blueprint.competencies.map(item => ({
            'TOS content version': contentVersion,
            'TOS source': blueprint.sourceTitle,
            'TOS source reference': blueprint.sourceReference || '',
            'Competency code': item.code || '',
            Competency: item.title,
            'Planned items': item.plannedItemCount,
            'Mapped items': item.actualItemCount,
            Difference: item.itemDifference,
            'Planned weight (%)': Number(item.plannedWeightPercentage.toFixed(2)),
            'Actual weight (%)': Number(item.actualWeightPercentage.toFixed(2)),
            'Response count': item.responseCount,
            'MPS (%)': item.mps === null ? 'N/A' : Number(item.mps.toFixed(2)),
            Evidence: item.evidenceStatus,
            Flag: item.leastLearned ? 'Least learned' : item.evidenceSufficient ? 'At/above threshold' : 'Not flagged',
        }));
        const levelRows = blueprint.cognitiveLevels.map(level => ({
            'TOS content version': contentVersion,
            'TOS source': blueprint.sourceTitle,
            'TOS source reference': blueprint.sourceReference || '',
            'Cognitive level': level.label,
            'Planned items': level.plannedItemCount,
            'Mapped items': level.actualItemCount,
            Difference: level.itemDifference,
            'Response count': level.responseCount,
            'MPS (%)': level.mps === null ? 'N/A' : Number(level.mps.toFixed(2)),
        }));
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(safeRows(competencyRows)), `TOS Competencies ${suffix}`);
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(safeRows(levelRows)), `TOS Levels ${suffix}`);
    });
    if (report.decisions?.length) {
        const decisionRows = report.decisions.map(decision => ({
            Section: sectionName(assignment.grade, decision.section),
            Term: decision.term,
            Mode: decision.assessment_mode,
            'Content version': decision.content_version,
            'Target type': decision.target_type,
            'Target': decision.target_label,
            'Decision': decisionActionLabel(decision.decision),
            Note: decision.note || '',
            'Recorded by account': decision.created_by,
            'Recorded at': decision.created_at,
            'Next administration outcome': nextDecisionOutcome(report, decision),
        }));
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(safeRows(decisionRows)), 'Decision History');
    }
    report.versions.forEach((version, index) => {
        const suffix = index + 1;
        const tosItemByQuestion = new Map(
            (version.tos?.items || []).map(item => [item.questionId, item])
        );
        const itemRows = version.items.map(item => ({
            'Content version': version.version,
            'Item ID': item.questionId,
            'Competency/topic': item.competency || 'Not mapped',
            'TOS competency code': tosItemByQuestion.get(item.questionId)?.competencyCode || '',
            'TOS competency': tosItemByQuestion.get(item.questionId)?.competencyTitle || '',
            'TOS cognitive level': tosItemByQuestion.get(item.questionId)?.cognitiveLevelLabel || '',
            Question: item.questionText,
            'Correct count': item.correctCount,
            'Response count': item.responseCount,
            'Difficulty (%)': Number(item.difficulty.toFixed(2)),
            'Upper correct': item.upperCorrect,
            'Upper group size': item.upperGroupSize,
            'Lower correct': item.lowerCorrect,
            'Lower group size': item.lowerGroupSize,
            'Discrimination index': item.discrimination === null ? `N/A (${item.discriminationStatus})` : Number(item.discrimination.toFixed(3)),
            Omissions: item.omittedCount,
            'Omission rate (%)': Number(item.omitRate.toFixed(2)),
            'Option counts': itemAnalysisOptionCounts(item),
            Flag: item.leastLearned ? 'Least learned' : '',
            Action: item.action,
            'Action reason': item.actionReason,
        }));
        const competencyRows = version.competencies.map(item => ({
            'Competency/topic': item.name,
            'Items in competency': item.itemCount,
            'Correct count': item.correctCount,
            'Response count': item.responseCount,
            'MPS (%)': Number(item.mps.toFixed(2)),
            Flag: item.leastLearned ? 'Least learned' : 'At/above threshold',
        }));
        XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(safeRows(itemRows)), `Items ${suffix}`);
        if (competencyRows.length) {
            XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(safeRows(competencyRows)), `Competencies ${suffix}`);
        }
    });
    XLSX.writeFile(workbook, analysisFilename(data, 'xlsx'));
}

function renderRoster() {
    const query = rosterSearch.value.trim().toLocaleLowerCase();
    clearRosterSearch.hidden = !query;
    const filtered = currentRoster.filter(student =>
        String(student.student_id_number || student.studentId).toLocaleLowerCase().includes(query) ||
        String(student.displayName).toLocaleLowerCase().includes(query)
    );
    rosterTableBody.replaceChildren();
    filtered.forEach((student) => {
        const row = document.createElement('tr');
        setCell(row, student.student_id_number || student.studentId).className = 'student-id-cell';
        setCell(row, student.displayName);
        const statusCell = setCell(row, student.active ? 'Active' : 'Inactive');
        const statusBadge = document.createElement('span');
        statusBadge.className = 'status-badge';
        statusBadge.dataset.status = student.active ? 'active' : 'inactive';
        statusBadge.textContent = student.active ? 'Active' : 'Inactive';
        statusCell.replaceChildren(statusBadge);
        const actionCell = document.createElement('td');
        if (student.active) {
            const requestButton = document.createElement('button');
            requestButton.type = 'button';
            requestButton.className = 'inline-action';
            requestButton.textContent = 'Request PIN reset';
            requestButton.addEventListener('click', async () => {
                if (!confirm(`Send a PIN reset request for ${student.displayName} to an administrator?`)) return;
                setButtonBusy(requestButton, true, 'Sending...');
                try {
                    const studentIdNumber = student.student_id_number || student.studentId;
                    const result = await invokeSupabaseFunction('teacher-workspace', assignmentRequest(selectedAssignment(), 'request-pin-reset', {
                        student_id_number: studentIdNumber,
                        studentId: studentIdNumber,
                    }));
                    setMessage(rosterStatus, result.alreadyPending
                        ? 'A reset request is already pending for this student.'
                        : 'PIN reset request sent to an administrator.', result.alreadyPending ? '' : 'success');
                    setButtonBusy(requestButton, false);
                    requestButton.disabled = true;
                    requestButton.textContent = result.alreadyPending ? 'Request pending' : 'Request sent';
                } catch (error) {
                    setMessage(rosterStatus, error.message || 'Could not send the PIN reset request.', 'error');
                    setButtonBusy(requestButton, false);
                }
            });
            actionCell.appendChild(requestButton);
        }
        row.appendChild(actionCell);
        rosterTableBody.appendChild(row);
    });
    if (!filtered.length) {
        const row = document.createElement('tr');
        const cell = setCell(row, '');
        cell.colSpan = 4;
        cell.className = 'empty-state';
        const content = document.createElement('div');
        content.className = 'roster-empty-content';
        const message = document.createElement('span');
        message.textContent = query
            ? 'No students match this search. Try another name or student ID number.'
            : 'No students are listed for this class.';
        content.appendChild(message);
        if (query) {
            const clearButton = document.createElement('button');
            clearButton.type = 'button';
            clearButton.textContent = 'Clear search';
            clearButton.addEventListener('click', clearRosterSearchValue);
            content.appendChild(clearButton);
        }
        cell.appendChild(content);
        rosterTableBody.replaceChildren(row);
    }
    rosterCount.textContent = `Showing ${filtered.length} of ${currentRoster.length} student(s).`;
}

function clearRosterSearchValue() {
    rosterSearch.value = '';
    renderRoster();
    rosterSearch.focus();
}

async function loadRoster() {
    const assignment = selectedAssignment();
    if (!assignment) return;
    setMessage(rosterStatus, 'Loading the shared student directory...', 'loading');
    rosterTableBody.setAttribute('aria-busy', 'true');
    try {
        const response = await invokeSupabaseFunction('teacher-workspace', assignmentRequest(assignment, 'roster'));
        currentRoster = response.roster || [];
        setMessage(rosterStatus, `${currentRoster.filter(student => student.active).length} active student(s). Student directory is read-only; PIN reset requests go to an administrator.`);
        renderRoster();
    } catch (error) {
        currentRoster = [];
        rosterCount.textContent = '';
        showEmptyRow(rosterTableBody, 4, 'Roster could not be loaded.');
        setMessage(rosterStatus, error.message || 'Could not load the student directory.', 'error');
    } finally {
        rosterTableBody.removeAttribute('aria-busy');
    }
}

async function loadHistory() {
    const assignment = selectedAssignment();
    if (!assignment) return [];
    setMessage(historyStatus, 'Loading upload history...', 'loading');
    historyTableBody.setAttribute('aria-busy', 'true');
    try {
        const response = await invokeSupabaseFunction('teacher-workspace', assignmentRequest(assignment, 'history'));
        const history = response.history || [];
        historyTableBody.replaceChildren();
        if (!history.length) {
            showEmptyRow(historyTableBody, 5, 'No uploads or restores are recorded for this assignment yet.');
            setMessage(historyStatus, 'Uploads and restores will appear here after exam content changes.');
            return history;
        }
        history.forEach((entry) => {
            const row = document.createElement('tr');
            const actionCell = setCell(row, entry.action === 'rollback' ? 'Rollback' : 'Upload');
            const actionBadge = document.createElement('span');
            actionBadge.className = 'status-badge';
            actionBadge.dataset.status = entry.action === 'rollback' ? 'rollback' : 'upload';
            actionBadge.textContent = entry.action === 'rollback' ? 'Restored' : 'Uploaded';
            actionCell.replaceChildren(actionBadge);
            const dateCell = setCell(row, '');
            const timestamp = new Date(entry.created_at);
            const date = document.createElement('span');
            date.className = 'history-date';
            date.textContent = Number.isNaN(timestamp.getTime()) ? 'Date unavailable' : timestamp.toLocaleDateString();
            const time = document.createElement('span');
            time.className = 'history-time';
            time.textContent = Number.isNaN(timestamp.getTime()) ? '' : timestamp.toLocaleTimeString();
            dateCell.append(date, time);
            setCell(row, entry.uploaded_by_email || 'Unknown account');
            const recoveryCell = setCell(row, entry.previous_questions_path && entry.previous_answer_key_path
                ? 'Previous version saved'
                : 'No previous version');
            recoveryCell.classList.add('recovery-status');
            const actionButtonCell = document.createElement('td');
            const rollbackButton = document.createElement('button');
            rollbackButton.type = 'button';
            rollbackButton.className = 'inline-action';
            rollbackButton.textContent = 'Restore';
            rollbackButton.disabled = !entry.previous_questions_path || !entry.previous_answer_key_path;
            rollbackButton.title = rollbackButton.disabled ? 'No complete previous version is available' : 'Restore the prior questions and answer key';
            rollbackButton.addEventListener('click', async () => {
                const assignmentLabel = `Grade ${assignment.grade} ${assignment.subject_name}, ${sectionName(assignment.grade, assignment.section)}, Term ${assignment.term}`;
                const historyDate = Number.isNaN(timestamp.getTime()) ? 'an unknown date' : timestamp.toLocaleString();
                if (!confirm(`Restore the previous questions and answer key for ${assignmentLabel}?\n\nSelected history entry: ${historyDate}.\nThe current version will be saved in history.`)) return;
                setButtonBusy(rollbackButton, true, 'Restoring...');
                setMessage(historyStatus, 'Restoring files and saving the current version to history...', 'loading');
                try {
                    await invokeSupabaseFunction('teacher-workspace', assignmentRequest(assignment, 'rollback', { historyId: entry.id }));
                    setMessage(historyStatus, 'Previous exam files restored. The version that was live beforehand was also saved in history.', 'success');
                    await loadAssignments();
                    await loadHistory();
                    renderReadiness();
                } catch (error) {
                    setMessage(historyStatus, error.message || 'Could not restore the selected version.', 'error');
                    setButtonBusy(rollbackButton, false);
                }
            });
            actionButtonCell.appendChild(rollbackButton);
            row.appendChild(actionButtonCell);
            historyTableBody.appendChild(row);
        });
        setMessage(historyStatus, `${history.length} record(s), newest first. Restoring a version preserves the version that is currently live.`);
        return history;
    } catch (error) {
        showEmptyRow(historyTableBody, 5, 'Upload history could not be loaded.');
        setMessage(historyStatus, error.message || 'Could not load upload history.', 'error');
        return null;
    } finally {
        historyTableBody.removeAttribute('aria-busy');
    }
}

async function loadOverview() {
    const assignment = selectedAssignment();
    if (!assignment) return;
    const rosterCount = document.getElementById('overview-roster-count');
    const resultCount = document.getElementById('overview-result-count');
    const uploadDate = document.getElementById('overview-upload-date');
    setMessage(overviewStatus, 'Loading class overview...', 'loading');
    const [rosterResult, resultsResult, historyResult] = await Promise.all([
        invokeSupabaseFunction('teacher-workspace', assignmentRequest(assignment, 'roster')).catch(error => ({ error })),
        invokeSupabaseFunction('teacher-workspace', assignmentRequest(assignment, 'results', { mode: 'all' })).catch(error => ({ error })),
        loadHistory(),
    ]);
    const history = historyResult || [];
    rosterCount.textContent = rosterResult.roster ? rosterResult.roster.filter(student => student.active).length : '—';
    resultCount.textContent = resultsResult.results ? resultsResult.results.length : '—';
    uploadDate.textContent = history.length
        ? Number.isNaN(Date.parse(history[0].created_at)) ? 'Date unavailable' : new Date(history[0].created_at).toLocaleDateString()
        : '—';
    if (rosterResult.error || resultsResult.error || historyResult === null) {
        setMessage(overviewStatus, 'Some overview details could not be loaded. Use the refresh controls in each section to try again.', 'error');
    } else {
        setMessage(overviewStatus, 'Overview is limited to this assigned class.');
    }
}

async function runPreflight() {
    preflightValid = false;
    uploadButton.disabled = true;
    setButtonBusy(previewButton, true, 'Validating...');
    setAssignmentSelectionDisabled(true);
    questionFileInput.disabled = true;
    answerKeyFileInput.disabled = true;
    setMessage(uploadStatus, 'Checking file size, question structure, unique IDs, and matching answer-key entries...', 'loading');
    uploadStatus.setAttribute('aria-busy', 'true');
    filePreview.hidden = true;
    try {
        const { questions, answerKey } = await validateSelectedFiles();
        previewList.replaceChildren();
        addPreviewItem(`${questions.length} questions and ${Object.keys(answerKey).length} matching answer-key entries validated.`);
        addPreviewItem('The server will validate the files again before replacing exam content.');
        addPreviewItem('Roster changes are managed separately by administrators.');
        filePreview.hidden = false;
        preflightValid = true;
        uploadButton.disabled = false;
        setMessage(uploadStatus, 'Validation passed. Review the preview and upload when ready.', 'success');
    } catch (error) {
        setMessage(uploadStatus, error.message || 'Could not validate the selected files.', 'error');
    } finally {
        uploadStatus.removeAttribute('aria-busy');
        setAssignmentSelectionDisabled(assignmentsByValue.size === 0);
        questionFileInput.disabled = false;
        answerKeyFileInput.disabled = false;
        setButtonBusy(previewButton, false);
        previewButton.disabled = !selectedAssignment();
        updateUploadProgress();
    }
}

async function onUpload(event) {
    event.preventDefault();
    if (!preflightValid) {
        setMessage(uploadStatus, 'Validate the selected files before uploading.', 'error');
        return;
    }
    const assignment = selectedAssignment();
    if (!assignment) return;
    const assignmentLabel = `Grade ${assignment.grade} ${assignment.subject_name}, ${sectionName(assignment.grade, assignment.section)}, Term ${assignment.term}`;
    if (!confirm(`Upload the validated exam files for ${assignmentLabel}?\n\nThis replaces the current files. The previous version is saved in history when available.`)) return;
    setButtonBusy(uploadButton, true, 'Uploading...');
    setButtonBusy(previewButton, true, 'Please wait...');
    setAssignmentSelectionDisabled(true);
    uploadInProgress = true;
    updateUploadProgress();
    questionFileInput.disabled = true;
    answerKeyFileInput.disabled = true;
    setMessage(uploadStatus, 'Rechecking both files on the server and uploading exam content...', 'loading');
    uploadStatus.setAttribute('aria-busy', 'true');
    try {
        const { questions, answerKey } = await validateSelectedFiles();
        await invokeSupabaseFunction('teacher-workspace', assignmentRequest(assignment, 'upload', { questions, answerKey }));
        uploadForm.reset();
        questionsFileName.textContent = 'No file selected.';
        answerKeyFileName.textContent = 'No file selected.';
        delete questionsFileName.dataset.state;
        delete answerKeyFileName.dataset.state;
        tosFileInput.value = '';
        tosApprovalConfirmation.checked = false;
        setMessage(tosStatus, 'Exam version changed. Upload the matching approved TOS before using TOS comparisons.');
        invalidateItemAnalysis('Exam files changed. Run item analysis again to refresh the report and exports.');
        preflightValid = false;
        filePreview.hidden = true;
        setMessage(uploadStatus, 'Exam files validated, archived when possible, and uploaded successfully.', 'success');
        try {
            await loadAssignments();
            await loadHistory();
            await loadOverview();
        } catch (error) {
            setMessage(uploadStatus, `Files were uploaded successfully, but workspace data could not refresh: ${error.message || 'refresh failed'}`, 'error');
        }
    } catch (error) {
        setMessage(uploadStatus, error.message || 'Upload failed. Contact an administrator if the problem continues.', 'error');
    } finally {
        uploadStatus.removeAttribute('aria-busy');
        uploadInProgress = false;
        setAssignmentSelectionDisabled(assignmentsByValue.size === 0);
        questionFileInput.disabled = false;
        answerKeyFileInput.disabled = false;
        setButtonBusy(uploadButton, false);
        setButtonBusy(previewButton, false);
        uploadButton.disabled = !preflightValid;
        previewButton.disabled = !selectedAssignment();
        updateUploadProgress();
    }
}

function setActiveTab(tab) {
    workspaceTabs.forEach((item) => {
        const selected = item === tab;
        item.setAttribute('aria-selected', String(selected));
        item.tabIndex = selected ? 0 : -1;
        const panel = document.getElementById(item.dataset.panel);
        panel.hidden = !selected;
        panel.classList.toggle('active', selected);
    });
    const panelId = tab.dataset.panel;
    if (panelId === 'panel-overview') loadOverview();
    else if (panelId === 'panel-results') loadResults();
    else if (panelId === 'panel-item-analysis') loadItemAnalysis();
    else if (panelId === 'panel-roster') loadRoster();
    else if (panelId === 'panel-history') loadHistory();
}

async function loadAssignments() {
    assignmentSummary.textContent = 'Loading assignments...';
    setAssignmentSelectionDisabled(true);
    try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        if (!session) {
            window.location.href = 'index.html';
            return false;
        }
        currentUserId = session.user.id;
        const result = await invokeSupabaseFunction('teacher-workspace', { action: 'list' });
        const assignments = result.assignments || [];
        const previousValue = assignmentSelect.value;
        assignmentSelect.replaceChildren();
        assignmentsByValue.clear();
        assignmentPaletteBySubject.clear();
        assignments.forEach((assignment) => {
            const option = document.createElement('option');
            option.value = `${assignment.grade}|${assignment.subject_code}|${assignment.section}|${assignment.term}`;
            option.textContent = `Grade ${assignment.grade} - ${assignment.subject_name} - ${sectionName(assignment.grade, assignment.section)} - Term ${assignment.term}`;
            assignmentSelect.appendChild(option);
            assignmentsByValue.set(option.value, assignment);
        });
        if (assignmentsByValue.has(previousValue)) assignmentSelect.value = previousValue;
        setAssignmentSelectionDisabled(!assignments.length);
        runItemAnalysisButton.disabled = !assignments.length;
        renderAssignmentCards();
        renderReadiness();
        if (!assignments.length) {
            assignmentSummary.textContent = 'No class assigned';
            setMessage(overviewStatus, 'No assigned classes are linked to this account. Contact an administrator if you believe this is incorrect.', 'error');
        }
        return assignments.length > 0;
    } catch (error) {
        assignmentSummary.textContent = 'Assignments unavailable';
        setAssignmentSelectionDisabled(true);
        assignmentCardList.replaceChildren();
        const errorState = document.createElement('li');
        errorState.className = 'assignment-empty';
        errorState.textContent = 'Could not load assignments. Refresh the page or contact an administrator.';
        assignmentCardList.appendChild(errorState);
        assignmentCardList.setAttribute('aria-busy', 'false');
        setMessage(overviewStatus, error.message || 'Could not load assignments. Contact an administrator.', 'error');
        throw error;
    }
}

assignmentSelect.addEventListener('change', async () => {
    invalidateItemAnalysis();
    invalidatePreflight();
    tosFileInput.value = '';
    tosApprovalConfirmation.checked = false;
    setMessage(tosStatus, 'Choose an approved TOS for the selected assignment and current exam version.');
    renderReadiness();
    const activePanel = document.querySelector('.workspace-panel.active')?.id;
    if (activePanel === 'panel-overview') await loadOverview();
    else if (activePanel === 'panel-results') await loadResults();
    else if (activePanel === 'panel-item-analysis') await loadItemAnalysis();
    else if (activePanel === 'panel-roster') await loadRoster();
    else if (activePanel === 'panel-history') await loadHistory();
});
[questionFileInput, answerKeyFileInput].forEach(input => input.addEventListener('change', () => {
    updateSelectedFile(input, input === questionFileInput ? questionsFileName : answerKeyFileName);
}));
previewButton.addEventListener('click', runPreflight);
uploadForm.addEventListener('submit', onUpload);
questionsTemplateButton.addEventListener('click', () => downloadTemplate('questions'));
answerKeyTemplateButton.addEventListener('click', () => downloadTemplate('answer-key'));
tosTemplateButton.addEventListener('click', downloadTosTemplate);
tosFileInput.addEventListener('change', () => {
    const file = tosFileInput.files[0];
    setMessage(tosStatus, file ? `${file.name} · ${(file.size / 1024).toFixed(1)} KB` : '');
    saveTosButton.disabled = !selectedAssignment() || !file || !tosApprovalConfirmation.checked;
});
tosApprovalConfirmation.addEventListener('change', () => {
    saveTosButton.disabled = !selectedAssignment() || !tosFileInput.files[0] || !tosApprovalConfirmation.checked;
});
saveTosButton.addEventListener('click', saveTosBlueprint);
document.getElementById('refresh-results-button').addEventListener('click', event =>
    refreshWithButton(event.currentTarget, 'Refreshing...', loadResults));
resultsModeInputs.forEach(input => input.addEventListener('change', loadResults));
document.getElementById('export-results-button').addEventListener('click', exportResults);
runItemAnalysisButton.addEventListener('click', loadItemAnalysis);
exportItemAnalysisCsvButton.addEventListener('click', exportItemAnalysisCsv);
exportItemAnalysisXlsxButton.addEventListener('click', exportItemAnalysisExcel);
itemAnalysisModeInputs.forEach(input => input.addEventListener('change', () =>
    invalidateItemAnalysis('Assessment mode changed. Run the analysis again before exporting.')));
itemAnalysisReports.addEventListener('submit', event => {
    void submitItemDecisionForm(event);
});
Object.values(itemAnalysisThresholdInputs).forEach(input => input.addEventListener('input', () =>
    invalidateItemAnalysis('Thresholds changed. Run the analysis again before exporting.')));
document.getElementById('refresh-roster-button').addEventListener('click', event =>
    refreshWithButton(event.currentTarget, 'Refreshing...', loadRoster));
rosterSearch.addEventListener('input', renderRoster);
clearRosterSearch.addEventListener('click', clearRosterSearchValue);
document.getElementById('refresh-history-button').addEventListener('click', event =>
    refreshWithButton(event.currentTarget, 'Refreshing...', loadHistory));
workspaceTabs.forEach((tab, index) => {
    tab.addEventListener('click', () => setActiveTab(tab));
    tab.addEventListener('keydown', (event) => {
        const next = event.key === 'ArrowRight' ? (index + 1) % workspaceTabs.length
            : event.key === 'ArrowLeft' ? (index - 1 + workspaceTabs.length) % workspaceTabs.length
            : event.key === 'Home' ? 0
            : event.key === 'End' ? workspaceTabs.length - 1
            : index;
        if (next === index) return;
        event.preventDefault();
        workspaceTabs[next].focus();
        setActiveTab(workspaceTabs[next]);
    });
});
document.getElementById('logout-button').addEventListener('click', async () => {
    const button = document.getElementById('logout-button');
    setButtonBusy(button, true, 'Signing out...');
    try {
        const { error } = await supabaseClient.auth.signOut();
        if (error) throw error;
        window.location.href = 'index.html';
    } catch (error) {
        setMessage(overviewStatus, error.message || 'Could not sign out. Please try again.', 'error');
        setButtonBusy(button, false);
    }
});

loadAssignments().then(hasAssignments => {
    if (hasAssignments) loadOverview();
}).catch((error) => {
    console.error('Could not load teacher assignments:', error);
    overviewStatus.textContent = 'Could not load assignments. Contact an administrator.';
});