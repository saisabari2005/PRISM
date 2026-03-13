// ===================== CONFIG =====================
const GROQ_API_KEY_STORAGE = 'prism_groq_api_key';
const GROQ_API_KEY = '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';

function getApiKey() {
    const stored = localStorage.getItem(GROQ_API_KEY_STORAGE);
    return (stored && stored.trim() !== '') ? stored.trim() : GROQ_API_KEY;
}

// ===================== TOPIC DATA =====================
const TOPICS = {
    'Quantitative Aptitude': [
        'Number System', 'Percentages', 'Ratio and Proportion', 'Averages',
        'Profit and Loss', 'Simple Interest', 'Compound Interest', 'Time and Work',
        'Pipes and Cisterns', 'Time Speed Distance', 'Boats and Streams',
        'Mixtures and Allegations', 'Permutations and Combinations', 'Probability',
        'Partnership', 'Ages', 'Data Interpretation', 'Quadratic Equations', 'Mensuration'
    ],
    'Logical Reasoning': [
        'Number Series', 'Alphabet Series', 'Coding-Decoding', 'Blood Relations',
        'Direction Sense', 'Syllogisms', 'Analogy', 'Odd One Out',
        'Statement and Conclusion', 'Statement and Assumption', 'Statement and Argument',
        'Cause and Effect', 'Puzzle Tests', 'Seating Arrangement',
        'Logical Sequences', 'Pattern Recognition', 'Calendar Problems', 'Clock Problems'
    ],
    'Verbal Ability': [
        'Synonyms', 'Antonyms', 'Vocabulary', 'One Word Substitution',
        'Idioms and Phrases', 'Fill in the Blanks', 'Sentence Correction',
        'Sentence Improvement', 'Sentence Rearrangement', 'Error Spotting',
        'Reading Comprehension', 'Para Jumbles', 'Active Passive Voice',
        'Direct Indirect Speech', 'Prepositions', 'Articles', 'Tenses'
    ]
};

// ===================== TIMER CONFIG =====================
const SECONDS_PER_QUESTION = 90; // 90 s / question  → 10 q = 15 min

// ===================== APP STATE =====================
let appState = {
    category: null,
    topic: null,
    level: 'Easy',
    questions: [],
    answers: {},
    currentIndex: 0,
    // Timer
    timerTotal: 0,
    timerRemaining: 0,
    timerInterval: null,
    testStartTime: null,
    // History for weak-topic analysis across sessions
    history: JSON.parse(localStorage.getItem('prism_history') || '[]')
};

// ===================== DOM REFS =====================
const viewContainer = document.getElementById('view-container');
const templates = {
    setup: document.getElementById('template-setup'),
    topics: document.getElementById('template-topics'),
    loading: document.getElementById('template-loading'),
    test: document.getElementById('template-test'),
    results: document.getElementById('template-results')
};

// ===================== INIT =====================
function init() {
    stopTimer();
    appState = {
        ...appState,
        category: null, topic: null, level: 'Easy',
        questions: [], answers: {}, currentIndex: 0,
        timerTotal: 0, timerRemaining: 0, timerInterval: null, testStartTime: null
    };
    renderSetupView();
}

// ===================== VIEW: SETUP =====================
function renderSetupView() {
    viewContainer.innerHTML = '';
    const node = templates.setup.content.cloneNode(true);

    node.querySelectorAll('.category-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            let selectedLevel = 'Easy';
            document.getElementsByName('difficulty').forEach(r => {
                if (r.checked) selectedLevel = r.value;
            });
            appState.level = selectedLevel;
            appState.category = btn.getAttribute('data-category');
            renderTopicsView(appState.category);
        });
    });

    viewContainer.appendChild(node);
}

// ===================== VIEW: TOPICS =====================
function renderTopicsView(category) {
    viewContainer.innerHTML = '';
    const node = templates.topics.content.cloneNode(true);

    node.getElementById('topics-category-name').textContent = category;

    const grid = node.getElementById('topics-grid');
    const topicList = TOPICS[category] || [];

    topicList.forEach((topicName, i) => {
        const btn = document.createElement('button');
        btn.className = 'topic-btn';
        btn.innerHTML = `<span class="topic-num">${i + 1}</span>${topicName}`;
        btn.addEventListener('click', () => {
            appState.topic = topicName;
            fetchQuestions(category, topicName, appState.level, getApiKey());
        });
        grid.appendChild(btn);
    });

    node.getElementById('btn-back-category').addEventListener('click', renderSetupView);
    viewContainer.appendChild(node);
}

// ===================== FETCH QUESTIONS =====================
async function fetchQuestions(selectedCategory, selectedTopic, selectedLevel, apiKey) {
    viewContainer.innerHTML = '';
    const loadingNode = templates.loading.content.cloneNode(true);
    viewContainer.appendChild(loadingNode);

    appState.questions = [];
    appState.answers = {};
    appState.currentIndex = 0;

    const prompt = `You are generating aptitude questions for a placement preparation platform called PRISM.

Generate exactly 10 MCQ questions for:
Category: ${selectedCategory}
Topic: ${selectedTopic}
Difficulty: ${selectedLevel}
Random seed: ${Date.now()}

Rules:
- Every question MUST be specifically about the topic "${selectedTopic}" within ${selectedCategory}.
- Do NOT mix other topics.
- Each question must have exactly 4 options and one correct answer.
- The answer field must contain ONLY the option letter: A, B, C, or D.
- Write a short 1–2 line explanation for EACH option explaining why it is correct or incorrect.

Return ONLY a valid JSON array with this exact structure (no extra text, no markdown):
[
  {
    "question": "...",
    "optionA": "...",
    "optionB": "...",
    "optionC": "...",
    "optionD": "...",
    "answer": "B",
    "explanationA": "Why option A is wrong or right.",
    "explanationB": "Why option B is wrong or right.",
    "explanationC": "Why option C is wrong or right.",
    "explanationD": "Why option D is wrong or right."
  }
]`;

    let fetchSuccess = false;
    const MAX_RETRIES = 3;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        try {
            console.log(`[Groq] Attempt ${attempt + 1}: "${selectedTopic}" | ${selectedLevel}`);
            const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: 'llama-3.3-70b-versatile',
                    messages: [
                        {
                            role: 'system',
                            content: 'You are a placement aptitude question generator. Always return only valid JSON arrays, no markdown, no commentary.'
                        },
                        { role: 'user', content: prompt }
                    ],
                    temperature: 0.75
                })
            });

            console.log(`[Groq] Status: ${response.status}`);

            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                if (response.status === 401) {
                    localStorage.removeItem(GROQ_API_KEY_STORAGE);
                    alert('❌ Invalid Groq API Key cleared. Please refresh and enter a valid key.');
                }
                throw new Error(errData.error?.message || 'API request failed');
            }

            const data = await response.json();
            let jsonStr = data.choices[0].message.content.trim();
            const match = jsonStr.match(/\[[\s\S]*\]/);
            if (!match) throw new Error('No JSON array in API response.');
            const generated = JSON.parse(match[0]);
            if (!Array.isArray(generated) || generated.length === 0)
                throw new Error('Empty questions array.');

            appState.questions = generated.map((q, i) => ({
                id: i,
                text: q.question,
                options: { A: q.optionA, B: q.optionB, C: q.optionC, D: q.optionD },
                answer: String(q.answer).trim().toUpperCase().charAt(0),
                explanations: {
                    A: q.explanationA || '',
                    B: q.explanationB || '',
                    C: q.explanationC || '',
                    D: q.explanationD || ''
                }
            }));

            console.log(`[Groq] ✅ ${appState.questions.length} questions loaded.`);
            fetchSuccess = true;
            break;

        } catch (err) {
            console.warn(`[Groq] Attempt ${attempt + 1} failed:`, err.message);
        }
    }

    if (!fetchSuccess) {
        console.warn('[Groq] All attempts failed. Using fallback.');
        appState.questions = getFallbackQuestions(selectedCategory, selectedTopic, selectedLevel);
    }

    renderTestView();
}

// ===================== FALLBACK =====================
function getFallbackQuestions(category, topic) {
    return Array.from({ length: 10 }, (_, i) => ({
        id: i,
        text: `[Fallback] ${category} — ${topic}: Question ${i + 1}. (AI unavailable)`,
        options: { A: 'Option A', B: 'Option B', C: 'Option C', D: 'Option D' },
        answer: 'A'
    }));
}

// ===================== VIEW: TEST =====================
function renderTestView() {
    viewContainer.innerHTML = '';
    const node = templates.test.content.cloneNode(true);

    node.getElementById('current-category-title').textContent = appState.category;
    node.getElementById('current-topic-badge').textContent = appState.topic;
    node.getElementById('total-q').textContent = appState.questions.length;

    const btnNext = node.getElementById('btn-next');
    btnNext.addEventListener('click', () => {
        if (appState.currentIndex === appState.questions.length - 1) {
            submitTest();
        } else {
            appState.currentIndex++;
            renderCurrentQuestion();
        }
    });

    node.getElementById('btn-submit-early').addEventListener('click', () => {
        if (confirm('Submit test early? All unanswered questions will be marked wrong.')) {
            submitTest();
        }
    });

    viewContainer.appendChild(node);
    renderCurrentQuestion();
    startTimer(appState.questions.length * SECONDS_PER_QUESTION);
}

// ===================== TIMER =====================
function startTimer(totalSeconds) {
    appState.timerTotal = totalSeconds;
    appState.timerRemaining = totalSeconds;
    appState.testStartTime = Date.now();

    updateTimerDisplay();

    appState.timerInterval = setInterval(() => {
        appState.timerRemaining--;
        updateTimerDisplay();

        if (appState.timerRemaining <= 0) {
            stopTimer();
            alert('⏰ Time is up! Your test is being submitted automatically.');
            submitTest();
        }
    }, 1000);
}

function stopTimer() {
    if (appState.timerInterval) {
        clearInterval(appState.timerInterval);
        appState.timerInterval = null;
    }
}

function updateTimerDisplay() {
    const timerDisplayEl = document.getElementById('timer-display');
    const timerBlock = document.getElementById('timer-block');
    if (!timerDisplayEl) return;

    const r = Math.max(0, appState.timerRemaining);
    const min = String(Math.floor(r / 60)).padStart(2, '0');
    const sec = String(r % 60).padStart(2, '0');
    timerDisplayEl.textContent = `${min}:${sec}`;

    // Colour state
    const pct = r / appState.timerTotal;
    timerBlock.classList.remove('warn', 'danger');
    if (pct <= 0.10) timerBlock.classList.add('danger');
    else if (pct <= 0.25) timerBlock.classList.add('warn');
}

// ===================== RENDER CURRENT QUESTION =====================
function renderCurrentQuestion() {
    const qContainer = document.getElementById('questions-container');
    const currQSpan = document.getElementById('current-q');
    const btnNext = document.getElementById('btn-next');
    const fillEl = document.getElementById('test-progress-fill');

    const idx = appState.currentIndex;
    const total = appState.questions.length;
    currQSpan.textContent = idx + 1;

    // Progress bar
    if (fillEl) {
        const pct = ((idx) / total) * 100;
        fillEl.style.width = `${pct}%`;
        fillEl.style.background = pct > 66 ? 'var(--success)' : pct > 33 ? 'var(--warn)' : 'var(--primary)';
    }

    const q = appState.questions[idx];

    // Button label
    if (idx === total - 1) {
        btnNext.textContent = 'Submit Test ✓';
        btnNext.style.background = 'var(--success)';
        btnNext.style.boxShadow = '0 4px 15px rgba(16,185,129,0.4)';
    } else {
        btnNext.textContent = 'Next Question →';
        btnNext.style.cssText = '';
        btnNext.className = 'action-btn primary';
    }
    btnNext.disabled = !appState.answers[q.id];

    // Build options
    let optionsHTML = '';
    for (const [key, val] of Object.entries(q.options)) {
        const sel = appState.answers[q.id] === key ? 'selected' : '';
        optionsHTML += `
            <div class="option-row ${sel}" data-q="${q.id}" data-opt="${key}">
                <div class="option-label">${key}</div>
                <div class="option-text">${val}</div>
            </div>`;
    }

    qContainer.innerHTML = '';
    const qEl = document.createElement('div');
    qEl.className = 'question-card view-enter';
    qEl.innerHTML = `
        <div class="question-text">${idx + 1}. ${q.text}</div>
        <div class="options-grid">${optionsHTML}</div>`;

    qEl.querySelectorAll('.option-row').forEach(row => {
        row.addEventListener('click', () => {
            qEl.querySelectorAll('.option-row').forEach(r => r.classList.remove('selected'));
            row.classList.add('selected');
            appState.answers[row.getAttribute('data-q')] = row.getAttribute('data-opt');
            btnNext.disabled = false;
        });
    });

    qContainer.appendChild(qEl);
}

// ===================== SUBMIT TEST =====================
function submitTest() {
    stopTimer();

    // Calc time taken
    const elapsedSec = appState.testStartTime
        ? Math.round((Date.now() - appState.testStartTime) / 1000)
        : appState.timerTotal;
    const timeTaken = formatTime(elapsedSec);

    let correct = 0;
    appState.questions.forEach(q => {
        if (appState.answers[q.id] === q.answer) correct++;
    });
    const total = appState.questions.length;
    const wrong = total - correct;
    const percent = Math.round((correct / total) * 100);

    // Save to history for future multi-topic analysis (stores last 50 sessions)
    const historyEntry = {
        category: appState.category,
        topic: appState.topic,
        level: appState.level,
        correct, total,
        percent,
        date: new Date().toISOString()
    };
    appState.history.push(historyEntry);
    if (appState.history.length > 50) appState.history.shift();
    localStorage.setItem('prism_history', JSON.stringify(appState.history));

    renderResultsView({ correct, wrong, total, percent, timeTaken });
}

function formatTime(totalSec) {
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

// ===================== VIEW: RESULTS =====================
function renderResultsView(results) {
    viewContainer.innerHTML = '';
    const node = templates.results.content.cloneNode(true);

    // Stats
    node.getElementById('stat-total').textContent = results.total;
    node.getElementById('stat-correct').textContent = results.correct;
    node.getElementById('stat-wrong').textContent = results.wrong;
    node.getElementById('stat-time').textContent = results.timeTaken;
    node.getElementById('score-percentage').textContent = `${results.percent}%`;

    // SVG ring
    const ring = node.getElementById('score-ring');
    ring.setAttribute('stroke-dasharray', `${results.percent},100`);
    let ringColor = '#ef4444';
    if (results.percent >= 70) ringColor = '#10b981';
    else if (results.percent >= 40) ringColor = '#f59e0b';
    ring.setAttribute('stroke', ringColor);

    // Meta badges
    node.getElementById('result-category-badge').textContent = `📂 ${appState.category}`;
    node.getElementById('result-topic-badge').textContent = `📌 ${appState.topic}`;
    node.getElementById('result-level-badge').textContent = `⚡ ${appState.level}`;

    // ===== WEAK TOPIC ANALYSIS =====
    renderAnalysis(node, results);

    // ===== ANSWER REVIEW =====
    const reviewContainer = node.getElementById('review-container');
    appState.questions.forEach((q, index) => {
        const selected = appState.answers[q.id];
        const isCorrect = selected === q.answer;
        const item = document.createElement('div');
        item.className = `review-item ${isCorrect ? 'review-correct' : 'review-wrong'}`;

        let optHTML = '';
        for (const [key, val] of Object.entries(q.options)) {
            let cls = 'review-option', indicator = '', indicatorCls = '';
            if (key === q.answer && key === selected) {
                cls += ' is-correct-ans'; indicator = '✓ Correct'; indicatorCls = 'ind-correct';
            } else if (key === q.answer) {
                cls += ' is-correct-ans'; indicator = '✓ Correct Answer'; indicatorCls = 'ind-correct';
            } else if (key === selected && !isCorrect) {
                cls += ' is-wrong-ans'; indicator = '✗ Your Answer'; indicatorCls = 'ind-wrong';
            }

            const explanation = (q.explanations && q.explanations[key]) ? q.explanations[key] : '';
            const expHTML = explanation
                ? `<div class="option-explanation">${explanation}</div>`
                : '';

            optHTML += `
                <div class="${cls}">
                    <div class="review-opt-top">
                        <span class="review-opt-label"><strong>${key}</strong></span>
                        <span class="review-opt-text">${val}</span>
                        ${indicator ? `<span class="review-indicator ${indicatorCls}">${indicator}</span>` : ''}
                    </div>
                    ${expHTML}
                </div>`;
        }

        item.innerHTML = `
            <div class="review-q-text">${index + 1}. ${q.text}</div>
            <div class="review-options">${optHTML}</div>`;
        reviewContainer.appendChild(item);
    });

    // Buttons
    node.getElementById('btn-retry-topic').addEventListener('click', () => {
        fetchQuestions(appState.category, appState.topic, appState.level, getApiKey());
    });
    node.getElementById('btn-restart').addEventListener('click', init);

    viewContainer.appendChild(node);

    // Animate bars after mount
    requestAnimationFrame(() => {
        document.querySelectorAll('.analysis-bar-fill[data-target]').forEach(el => {
            el.style.width = el.getAttribute('data-target') + '%';
        });
    });
}

// ===================== WEAK TOPIC ANALYSIS =====================
function renderAnalysis(node, currentResults) {
    const container = node.getElementById('analysis-content');

    // ── Current session (this topic only) ──
    // Group questions by topic (all from same topic in this session)
    const sessionTopic = appState.topic;
    const sessionCategory = appState.category;
    const sessionPercent = currentResults.percent;

    // ── Historical data: last N sessions ──
    // Group by category → topic
    const historyMap = {}; // { category: { topic: { correct, total } } }
    appState.history.forEach(entry => {
        if (!historyMap[entry.category]) historyMap[entry.category] = {};
        if (!historyMap[entry.category][entry.topic])
            historyMap[entry.category][entry.topic] = { correct: 0, total: 0 };
        historyMap[entry.category][entry.topic].correct += entry.correct;
        historyMap[entry.category][entry.topic].total += entry.total;
    });

    // ── Build per-topic rows for current category ──
    const catData = historyMap[sessionCategory] || {};
    const topicRows = Object.entries(catData)
        .map(([topic, d]) => ({
            topic,
            percent: Math.round((d.correct / d.total) * 100),
            total: d.total
        }))
        .sort((a, b) => a.percent - b.percent); // weakest first

    let html = '';

    if (topicRows.length > 0) {
        html += `<p style="color:var(--text-sec);font-size:0.88rem;margin-bottom:1rem;">
            Based on your last ${appState.history.length} session(s) in <strong style="color:var(--text-main)">${sessionCategory}</strong>:
        </p>`;

        topicRows.forEach(row => {
            const color = row.percent >= 70 ? 'var(--success)' : row.percent >= 40 ? 'var(--warn)' : 'var(--danger)';
            html += `
            <div class="analysis-topic-row">
                <div class="analysis-topic-label">
                    <span class="analysis-topic-name">${row.topic}</span>
                    <span class="analysis-topic-pct" style="color:${color}">${row.percent}%</span>
                </div>
                <div class="analysis-bar-track">
                    <div class="analysis-bar-fill" style="width:0%;background:${color}" data-target="${row.percent}"></div>
                </div>
            </div>`;
        });
    } else {
        // First session — show only this session's result
        const color = sessionPercent >= 70 ? 'var(--success)' : sessionPercent >= 40 ? 'var(--warn)' : 'var(--danger)';
        html += `
        <div class="analysis-topic-row">
            <div class="analysis-topic-label">
                <span class="analysis-topic-name">${sessionTopic}</span>
                <span class="analysis-topic-pct" style="color:${color}">${sessionPercent}%</span>
            </div>
            <div class="analysis-bar-track">
                <div class="analysis-bar-fill" style="width:0%;background:${color}" data-target="${sessionPercent}"></div>
            </div>
        </div>`;
    }

    // ── Recommendation banner ──
    const weakTopics = topicRows.filter(r => r.percent < 50);
    const averageTopics = topicRows.filter(r => r.percent >= 50 && r.percent < 70);
    let bannerClass = 'strong', bannerIcon = '🏆', bannerTitle = '', bannerBody = '';

    if (sessionPercent < 40) {
        bannerClass = 'weak';
        bannerIcon = '🔴';
        bannerTitle = `Focus heavily on "${sessionTopic}"`;
        bannerBody = `Your score of ${sessionPercent}% indicates significant gaps. Revisit fundamentals, practice more problems, and then retry this topic.`;
    } else if (sessionPercent < 70) {
        bannerClass = 'average';
        bannerIcon = '🟡';
        bannerTitle = `Keep practicing "${sessionTopic}"`;
        bannerBody = `Good effort! A score of ${sessionPercent}% shows decent understanding but there's room to improve. Try the Intermediate or Advanced level next.`;
    } else {
        bannerClass = 'strong';
        bannerIcon = '🟢';
        bannerTitle = `Excellent performance on "${sessionTopic}"!`;
        bannerBody = `You scored ${sessionPercent}% — great job! Challenge yourself by trying a harder difficulty or a related topic.`;
    }

    // Add weak topic cross-category suggestion
    if (weakTopics.length > 0) {
        const weakList = weakTopics.slice(0, 3).map(t => `"${t.topic}"`).join(', ');
        bannerBody += ` Also focus on: ${weakList}.`;
    }

    html += `
    <div class="recommendation-banner ${bannerClass}">
        <div class="rec-icon">${bannerIcon}</div>
        <div class="rec-text">
            <strong>${bannerTitle}</strong>
            ${bannerBody}
        </div>
    </div>`;

    container.innerHTML = html;
}

// ===================== BOOT =====================
init();
