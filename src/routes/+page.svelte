<script>
	import { afterUpdate } from 'svelte';
	const typeLabels = {
		short: '단답형',
		mcq: '객관식',
		match: '연결형'
	};

	const difficultyLabels = {
		L0: '기초',
		L1: '기본',
		L2: '심화',
		L3: '도전'
	};

const skillNames = {
		S1: '컴퓨팅 시스템 개념',
		S2: '하드웨어/소프트웨어 구분',
		S3: '시스템SW vs 응용SW',
		S4: '센서의 정의와 역할',
		S5: '피지컬 컴퓨팅: 입력-처리-출력',
		S6: '진위/선택지 판별(오개념 교정)'
	};

const skillConceptDetails = {
	S1: '컴퓨팅 시스템은 하드웨어와 소프트웨어가 함께 문제를 해결하는 장치입니다.',
	S2: '하드웨어는 물리 장치, 소프트웨어는 명령과 데이터를 모아 작업을 지시하는 프로그램입니다.',
	S3: '시스템 소프트웨어는 하드웨어를 제어하고, 응용 소프트웨어는 사용 목적에 맞는 작업을 제공합니다.',
	S4: '센서는 주변 환경 정보를 전기 신호로 바꾸어 컴퓨터가 이해하도록 돕습니다.',
	S5: '피지컬 컴퓨팅은 입력→처리→출력 흐름으로 물리 세계와 상호작용합니다.',
	S6: '진위 문제는 개념 정의를 정확히 이해한 뒤 옳고 그름을 판단해야 합니다.'
};

const splitLines = (text) =>
	text
		.split(/\n+/)
		.map((line) => line.trim())
		.filter(Boolean);

	const statusText = {
		idle: '대기',
		running: '진행 중',
		done: '완료',
		error: '확인 필요'
	};

	let loading = '';
	let showError = false;
	let errorMessage = '';

	let flowStatus = 'idle';
	let sessionActive = false;
	let sessionDone = false;

	/** @type {string[]} */
	let askedIds = [];
	/** @type {Record<string, any>} */
	let questionArchive = {};

	/** @type {any | null} */
	let currentQuestion = null;
	let currentResponse = '';
	let waitingNext = false;

	let messageIndex = 0;
	/** @type {Array<{ id: string; role: 'bot' | 'user'; text: string; meta?: Record<string, any> }>} */
	let conversation = [];
	let chatLogRef;

	/** @type {{ questionId: string; correct: boolean }[]} */
	let results = [];
	/** @type {string[]} */
	let mistakes = [];

	/** @type {{ breakdown: Array<{ skill: string; skillName: string; total: number; correct: number; accuracy: number }>; explanation: string } | null} */
	let summary = null;
	let summaryLoading = false;

	const isLoading = (target) => loading === target;

	function setLoading(target) {
		loading = target;
		showError = false;
		errorMessage = '';
	}

	function clearLoading() {
		loading = '';
	}

	function setError(message) {
		errorMessage = message;
		showError = true;
		flowStatus = 'error';
	}

	function formatPercent(value) {
		return `${Math.round(value * 100)}%`;
	}

	function nextMessageId(role) {
		return `${role}-${Date.now()}-${messageIndex++}`;
	}

	function addMessage(role, text, meta = {}) {
		conversation = [...conversation, { id: nextMessageId(role), role, text, meta }];
	}

const BOT_DELAY_BASE = 320;
const BOT_DELAY_VARIANCE = 520;

	const sleep = (ms) =>
		new Promise((resolve) => {
			const timer = setTimeout(() => {
				clearTimeout(timer);
				resolve();
			}, ms);
		});

	async function pushBotMessage(text, meta = {}, options = {}) {
		const { instant = false, extraDelay = 0 } = options;
		const delay = instant ? 0 : BOT_DELAY_BASE + Math.random() * BOT_DELAY_VARIANCE + extraDelay;
		await sleep(delay);
		addMessage('bot', text, meta);
	}

	afterUpdate(() => {
		if (chatLogRef) {
			chatLogRef.scrollTop = chatLogRef.scrollHeight;
		}
	});

	function resetSession() {
		sessionActive = false;
		sessionDone = false;
		askedIds = [];
		questionArchive = {};
		currentQuestion = null;
		currentResponse = '';
		waitingNext = false;
		results = [];
		mistakes = [];
		summary = null;
		summaryLoading = false;
		flowStatus = 'idle';
		showError = false;
		errorMessage = '';
		messageIndex = 0;
		conversation = [];
	}

	async function startMission() {
		resetSession();
		sessionActive = true;
		flowStatus = 'running';
		await pushBotMessage('👋 안녕하세요! 지금부터 학습 미션을 함께 진행해 볼까요? 제가 퀴즈를 하나씩 드릴게요.', {}, { instant: true });
		await loadNextQuestion();
	}

	async function loadNextQuestion({ announce = false } = {}) {
		try {
			setLoading('question');
			currentResponse = '';
			waitingNext = false;

			const response = await fetch('/api/tutor', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'next_question',
					module: 'm1_1',
					exclude: askedIds
				})
			});

			const data = await response.json();
			if (!response.ok) {
				throw new Error(data?.error ?? '퀴즈를 불러오지 못했습니다.');
			}

			if (data.done) {
				currentQuestion = null;
				sessionDone = true;
				await pushBotMessage('👏 모든 퀴즈를 풀었습니다! 아래 맞춤 개념 설명 카드에서 결과를 확인해 보세요.', {
					kind: 'complete'
				});
				await summarizeIfNeeded();
				return;
			}

			const questionNumber = askedIds.length + 1;
			currentQuestion = data.question;
			askedIds = [...askedIds, data.question.id];
			questionArchive = { ...questionArchive, [data.question.id]: data.question };

			if (announce) {
				await pushBotMessage('다음 퀴즈를 준비해 볼게요! 잠시만 기다려 주세요.✨', {
					kind: 'info'
				});
			}

			await pushBotMessage(`퀴즈 ${questionNumber}번. ${data.question.stem}`, {
				kind: 'question',
				number: questionNumber,
				type: data.question.type,
				difficulty: data.question.difficulty,
				skill: data.question.skill
			});
		} catch (error) {
			console.error(error);
			setError(error.message ?? '퀴즈를 불러오는 중 오류가 발생했습니다.');
		} finally {
			clearLoading();
		}
	}

	function hasMistake(questionId) {
		return mistakes.includes(questionId);
	}

	async function submitResponse() {
		if (!currentQuestion || !currentResponse.trim() || waitingNext) return;

		const activeQuestion = currentQuestion;
		const answerText = currentResponse.trim();
		addMessage('user', answerText, {
			kind: 'answer',
			questionId: activeQuestion.id
		});

		try {
			setLoading('grade');
			const response = await fetch('/api/tutor', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'grade_answer',
					module: 'm1_1',
					questionId: activeQuestion.id,
					response: answerText
				})
			});

			const data = await response.json();
			if (!response.ok) {
				throw new Error(data?.error ?? '채점에 실패했습니다.');
			}

			const result = data.result ?? {};
			const kind = result.skipped
				? 'feedback-skip'
				: result.correct
					? 'feedback-correct'
					: 'feedback-incorrect';

			const alreadyMistaken = hasMistake(activeQuestion.id);

			if (!result.correct && !result.skipped && alreadyMistaken) {
				await pushBotMessage('괜찮아요! 이 퀴즈는 패스하고 다음으로 넘어가 볼게요.', {
					kind: 'feedback-skip',
					questionId: activeQuestion.id,
					skill: data.skill ?? activeQuestion.skill
				});
				waitingNext = true;
				currentQuestion = null;
				currentResponse = '';
				await loadNextQuestion({ announce: true });
				return;
			}

			let explanation = '';
			const feedbackText =
				result.feedback ?? (result.correct ? '잘했습니다~' : '앗! 다시 생각해보세요');

			if (result.skipped) {
				explanation = result.explain ?? '';
			} else if (!result.correct) {
				explanation = result.explain ?? '';
			}

			if (explanation && feedbackText.trim() === explanation.trim()) {
				explanation = '';
			}

			await pushBotMessage(feedbackText, {
				kind,
				...(explanation ? { explain: explanation } : {}),
				questionId: activeQuestion.id,
				skill: data.skill ?? activeQuestion.skill
			});

			if (!result.correct && !result.skipped) {
				mistakes = [...mistakes, activeQuestion.id];
				return;
			}

			const hadMistake = hasMistake(activeQuestion.id);
			const filtered = results.filter((entry) => entry.questionId !== activeQuestion.id);
			const finalCorrect = result.correct ? (hadMistake ? false : true) : false;
			results = [...filtered, { questionId: activeQuestion.id, correct: finalCorrect }];

			waitingNext = true;
			currentQuestion = null;
			currentResponse = '';
			await loadNextQuestion({ announce: true });
		} catch (error) {
			console.error(error);
			setError(error.message ?? '채점 중 오류가 발생했습니다.');
		} finally {
			clearLoading();
		}
	}

	function computeBreakdown() {
		const stats = new Map();

		for (const entry of results) {
			const question = questionArchive[entry.questionId];
			if (!question) continue;

			if (!stats.has(question.skill)) {
				stats.set(question.skill, {
					skill: question.skill,
					skillName: skillNames[question.skill] ?? question.skill,
					total: 0,
					correct: 0
				});
			}

			const stat = stats.get(question.skill);
			stat.total += 1;
			if (entry.correct) {
				stat.correct += 1;
			}
		}

		return Array.from(stats.values()).map((stat) => ({
			...stat,
			accuracy: stat.total > 0 ? stat.correct / stat.total : 0
		}));
	}

	async function summarizeIfNeeded() {
		const breakdown = computeBreakdown();

		if (breakdown.length === 0) {
			summary = null;
			flowStatus = sessionDone ? 'done' : 'idle';
			return;
		}

		summaryLoading = true;
		try {
			const hasWeak = breakdown.some((entry) => entry.accuracy < 1);

			if (!hasWeak) {
				summary = {
					breakdown,
					explanation: '훌륭해요! 모든 퀴즈를 정확히 풀었습니다.'
				};
			} else {
				const response = await fetch('/api/tutor', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						action: 'summarize',
						module: 'm1_1',
						results
					})
				});

				const data = await response.json();
				if (!response.ok) {
					throw new Error(data?.error ?? '맞춤 개념 설명을 준비하지 못했습니다.');
				}
				summary = data.summary;
			}

				// 이미 완료 멘트를 보여주었으므로 추가 안내는 생략
			flowStatus = 'done';
		} catch (error) {
			console.error(error);
			setError(error.message ?? '맞춤 개념 정리 중 오류가 발생했습니다.');
		} finally {
			summaryLoading = false;
		}
	}

	async function goToNextQuestion() {
		if (!waitingNext) return;
		await loadNextQuestion();
	}

	function canSubmitCurrent() {
		return !!currentQuestion && currentResponse.trim().length > 0 && !isLoading('grade') && !waitingNext;
	}

	function resetAll() {
		resetSession();
		recapData = null;
	}
</script>

<svelte:head>
	<title>지니 튜터 - 모듈 M1_1 학습 복습</title>
</svelte:head>

<div class="page">
	<header class="hero">
		<div class="hero-text">
			<h1>오늘 배운 내용을 복습해 볼까요?</h1>
			<p>중학교 정보 과목 <strong>1단원 1강</strong> 내용을 복습하고 부족한 부분을 보강해 드릴게요.</p>
			<div class="actions">
				<button class="primary" on:click={startMission} disabled={isLoading('question')}>
					{isLoading('question')
						? '퀴즈 불러오는 중...'
						: sessionActive
						? '다시 시작하기'
						: '학습 미션 시작'}
				</button>
				<button class="ghost" on:click={resetAll} disabled={!sessionActive && !summary}>
					학습 초기화
				</button>
		</div>
			<div class={`status-pill single ${flowStatus}`}>
				<span class="dot"></span>
				<span class="label">진행 상태</span>
				<span class="state">{statusText[flowStatus]}</span>
			</div>
		</div>
		<div class="hero-visual" aria-hidden="true">
			<div class="sun"></div>
			<img src="/mascot.png" alt="" />
		</div>
	</header>

	{#if showError && errorMessage}
		<div class="alert error" role="alert">
			<strong>문제가 발생했어요.</strong>
			<p>{errorMessage}</p>
					</div>
					{/if}

	<section class="card mission-card">
		<header class="card-header">
			<h2>학습 미션</h2>
			{#if sessionActive}
				<span class="badge">{results.length + (currentQuestion ? 1 : 0)}번 풀이 중</span>
			{/if}
		</header>

		{#if sessionActive}
			<div class="chat-container">
				<div class="chat-log" bind:this={chatLogRef}>
					{#each conversation as bubble (bubble.id)}
						<div class={`chat-row ${bubble.role} ${bubble.meta?.kind ?? 'normal'}`}>
							{#if bubble.role === 'bot'}
								<div class="avatar bot">
									<img src="/mascot.png" alt="코램지 튜터" />
								</div>
							{:else}
								<div class="avatar user">
									<span>나</span>
								</div>
							{/if}
							<div class="chat-bubble">
								<div class="bubble-content">
									<p>{bubble.text}</p>
									{#if bubble.meta?.kind === 'question'}
										<small>
											유형: {typeLabels[bubble.meta.type] ?? bubble.meta.type} · 난이도:
											{difficultyLabels[bubble.meta.difficulty] ?? bubble.meta.difficulty} · 스킬:
											{skillNames[bubble.meta.skill] ?? bubble.meta.skill}
										</small>
									{:else if bubble.meta?.explain}
										<small>{bubble.meta.explain}</small>
									{/if}
								</div>
							</div>
						</div>
					{/each}
				</div>

				{#if currentQuestion}
					<div class="chat-input-card">
						{#if currentQuestion.type === 'mcq' && currentQuestion.choices}
							<div class="choices compact">
								{#each currentQuestion.choices as choice}
									<label>
										<input
											type="radio"
											name="current-choice"
											value={choice}
											checked={currentResponse === choice}
											on:change={() => (currentResponse = choice)}
											disabled={waitingNext}
										/>
										<span>{choice}</span>
									</label>
								{/each}
							</div>
						{:else if currentQuestion.type === 'match'}
							<textarea
								rows="3"
								placeholder="예: 마이크=입력, GPU=출력, SD카드=기억"
								bind:value={currentResponse}
								disabled={waitingNext}
							></textarea>
						{:else}
							<input
								type="text"
								placeholder="대화를 시작하세요"
								bind:value={currentResponse}
								disabled={waitingNext}
							/>
						{/if}

						<div class="chat-actions">
								<button class="primary" on:click={submitResponse} disabled={!canSubmitCurrent()}>
								{isLoading('grade') ? '채점 중…' : '전송 ✈️'}
							</button>
							{#if waitingNext}
								<button class="ghost" on:click={goToNextQuestion} disabled={isLoading('question')}>
									{isLoading('question') ? '다음 퀴즈 준비 중…' : '다음 퀴즈'}
								</button>
							{/if}
						</div>
					</div>
				{:else if sessionDone}
					<p class="placeholder">모든 퀴즈를 풀었습니다. 아래 맞춤 개념 설명을 확인해 보세요.</p>
				{:else}
					<p class="placeholder">다음 퀴즈를 불러오는 중입니다…</p>
				{/if}
			</div>
		{:else}
			<p class="placeholder">“학습 미션 시작”을 눌러 퀴즈 봇과 대화를 시작하세요.</p>
		{/if}
	</section>

	{#if summary}
		<section class="card summary-card">
			<header class="card-header">
				<h2>맞춤 개념 설명</h2>
				{#if summaryLoading}
					<span class="badge neutral">정리 중…</span>
				{/if}
			</header>
			<div class="summary-body">
				{#if summary.explanation}
					<div class="summary-intro">
						<ul>
							{#each splitLines(summary.explanation) as line}
								<li>{line}</li>
							{/each}
						</ul>
					</div>
				{/if}
				<div class="summary-grid">
					{#each summary.breakdown as row}
						<div class={`summary-item ${row.accuracy < 1 ? 'need-review' : 'mastered'}`}>
							<header>
								<h3>{row.skillName}</h3>
								<span class="accuracy">{formatPercent(row.accuracy)}</span>
							</header>
							<p class="concept">{skillConceptDetails[row.skill] ?? '핵심 정의를 다시 정리해 보세요.'}</p>
							<footer>
								<span>{row.correct} / {row.total} 정답</span>
								{#if row.accuracy < 1}
									<em>추가 복습 권장</em>
								{:else}
									<em>아주 좋아요!</em>
								{/if}
							</footer>
						</div>
					{/each}
				</div>
			</div>
		</section>
	{:else if sessionDone && !summaryLoading}
		<section class="card summary-card">
			<header class="card-header">
				<h2>맞춤 개념 설명</h2>
			</header>
			<p class="placeholder">결과를 정리하는 중 오류가 발생했을 수 있습니다. 다시 시도하려면 학습 미션을 새로 시작하세요.</p>
		</section>
	{/if}
</div>

<style>
	:global(body) {
		margin: 0;
		font-family: 'Pretendard', 'Noto Sans KR', system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
		background: linear-gradient(180deg, #fff7d6 0%, #fffaf0 40%, #ffffff 100%);
		color: #1f2937;
	}

	.page {
		max-width: 960px;
		margin: 0 auto;
		padding: 2.5rem 1.5rem 4rem;
		display: flex;
		flex-direction: column;
		gap: 2rem;
	}

	.hero {
		display: grid;
		grid-template-columns: 1fr 320px;
		gap: 2rem;
		align-items: center;
		background: rgba(255, 255, 255, 0.75);
		border-radius: 24px;
		padding: 2rem;
		box-shadow:
			0 12px 40px rgba(255, 193, 7, 0.25),
			0 2px 16px rgba(255, 193, 7, 0.2);
		position: relative;
		overflow: hidden;
	}

	.hero::before {
		content: '';
		position: absolute;
		inset: 0;
		background: linear-gradient(135deg, rgba(255, 224, 138, 0.25), rgba(255, 186, 75, 0.15));
		z-index: 0;
	}

	.hero-text,
	.hero-visual {
		position: relative;
		z-index: 1;
	}

	.hero-text h1 {
		margin: 0 0 0.75rem;
		font-size: 2rem;
		color: #2d1b3d;
	}

	.hero-text p {
		margin: 0;
		line-height: 1.65;
		color: #4b5563;
	}

	.hero-text strong {
		color: #ef7b00;
	}

	.actions {
		margin-top: 1.5rem;
		display: flex;
		gap: 0.75rem;
	}


	.status-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.4rem 0.75rem;
		border-radius: 999px;
		font-size: 0.8rem;
		background: rgba(255, 255, 255, 0.6);
		border: 1px solid rgba(209, 213, 219, 0.6);
	}

	.status-pill.single {
		margin-top: 1rem;
	}

	.status-pill .dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: #d1d5db;
	}

	.status-pill .label {
		font-weight: 600;
		color: #4b5563;
	}

	.status-pill .state {
		font-weight: 600;
		color: #6b7280;
	}

	.status-pill.running {
		background: rgba(191, 219, 254, 0.35);
		border-color: rgba(96, 165, 250, 0.55);
	}

	.status-pill.running .dot {
		background: #60a5fa;
	}

	.status-pill.done {
		background: rgba(187, 247, 208, 0.45);
		border-color: rgba(74, 222, 128, 0.65);
		color: #047857;
	}

	.status-pill.done .dot {
		background: #22c55e;
	}

	.status-pill.done .state {
		color: #047857;
	}

	.status-pill.error {
		background: rgba(254, 226, 226, 0.55);
		border-color: rgba(248, 113, 113, 0.6);
		color: #b91c1c;
	}

	.status-pill.error .dot {
		background: #ef4444;
	}

	.status-pill.error .state {
		color: #b91c1c;
	}

	button {
		border: none;
		font-weight: 600;
		border-radius: 999px;
		padding: 0.75rem 1.5rem;
		cursor: pointer;
		font-size: 0.95rem;
		transition: transform 0.2s ease, box-shadow 0.2s ease, opacity 0.2s ease;
	}

	button:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}

	.primary {
		color: #3f2400;
		background: linear-gradient(135deg, #ffd54f 0%, #ffb300 100%);
		box-shadow: 0 6px 20px rgba(255, 193, 7, 0.35);
	}

	.primary:hover:not(:disabled) {
		transform: translateY(-1px);
		box-shadow: 0 12px 24px rgba(255, 193, 7, 0.45);
	}

	.ghost {
		background: rgba(255, 255, 255, 0.85);
		color: #6b7280;
		border: 1px solid rgba(255, 193, 7, 0.35);
	}

	.ghost:hover:not(:disabled) {
		transform: translateY(-1px);
		box-shadow: 0 6px 16px rgba(107, 114, 128, 0.15);
	}

	.hero-visual {
		display: flex;
		align-items: center;
		justify-content: center;
		position: relative;
	}

	.sun {
		position: absolute;
		width: 220px;
		height: 220px;
		border-radius: 50%;
		background: radial-gradient(circle, rgba(255, 213, 79, 0.9), rgba(255, 255, 255, 0));
		filter: blur(8px);
		animation: pulse 6s infinite ease-in-out;
	}

	.hero-visual img {
		width: 220px;
		height: 220px;
		object-fit: contain;
		filter: drop-shadow(0 18px 30px rgba(238, 158, 0, 0.35));
	}

	@keyframes pulse {
		0%, 100% {
			transform: scale(0.95);
			opacity: 0.9;
		}
		50% {
			transform: scale(1.05);
			opacity: 1;
		}
	}

	.card {
		background: rgba(255, 255, 255, 0.88);
		border-radius: 20px;
		padding: 1.75rem;
		box-shadow:
			0 10px 28px rgba(17, 24, 39, 0.08),
			0 1px 0 rgba(255, 255, 255, 0.6) inset;
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
	}

	.card-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}

	.card-header h2 {
		margin: 0;
		font-size: 1.25rem;
		color: #2d1b3d;
	}

	.link {
		padding: 0.25rem 0.75rem;
		background: transparent;
		color: #a16207;
		border-radius: 999px;
		border: 1px solid rgba(161, 98, 7, 0.35);
		font-size: 0.85rem;
	}

	.placeholder {
		color: #9ca3af;
		margin: 0;
	}

	.recap-content {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 1.5rem;
	}

	.recap-list {
		margin: 0;
		padding-left: 1.25rem;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.self-check h3 {
		margin: 0 0 0.75rem;
		font-size: 1rem;
		color: #a16207;
	}

	.self-check ol {
		margin: 0;
		padding-left: 1.25rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.badge {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0.35rem 0.75rem;
		font-size: 0.8rem;
		border-radius: 999px;
		background: rgba(255, 193, 7, 0.18);
		color: #a16207;
	}

	.badge.success {
		background: rgba(34, 197, 94, 0.2);
		color: #047857;
	}

	.badge.neutral {
		background: rgba(59, 130, 246, 0.18);
		color: #1d4ed8;
	}

	.chat-container {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 1.25rem;
	}

	.chat-log {
		width: 100%;
		max-width: 720px;
		min-height: 280px;
		max-height: 520px;
		padding: 1rem;
		overflow-y: auto;
		border-radius: 18px;
		border: 1px solid rgba(148, 163, 184, 0.28);
		background: rgba(248, 250, 252, 0.94);
		box-shadow: 0 10px 28px rgba(15, 23, 42, 0.08);
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
	}

	.chat-row {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		width: 100%;
	}

	.chat-row.bot {
		justify-content: flex-start;
	}

	.chat-row.user {
		justify-content: flex-end;
		flex-direction: row;
	}

	.chat-row.user .chat-bubble {
		order: 1;
	}

	.chat-row.user .bubble-content {
		text-align: right;
	}

	.chat-row.user .avatar {
		order: 2;
		margin-left: 0.75rem;
	}

	.chat-bubble {
		display: flex;
	}

	.chat-bubble .bubble-content {
		max-width: 78%;
		padding: 0.9rem 1.1rem;
		border-radius: 18px;
		display: grid;
		gap: 0.4rem;
		box-shadow: 0 6px 16px rgba(15, 23, 42, 0.12);
	}

	.chat-bubble p {
		margin: 0;
		line-height: 1.6;
	}

	.chat-bubble small {
		margin: 0;
		color: rgba(71, 85, 105, 0.85);
		font-size: 0.85rem;
	}

.chat-row.bot .chat-bubble .bubble-content {
	background: rgba(72, 99, 246, 0.12);
	border: 1px solid rgba(72, 99, 246, 0.35);
	color: #1d4ed8;
}

	.chat-row.bot.question .chat-bubble .bubble-content {
		background: rgba(72, 99, 246, 0.08);
		border: 2px solid rgba(72, 99, 246, 0.75);
		color: #1e3a8a;
		box-shadow:
			0 6px 18px rgba(72, 99, 246, 0.18),
			0 0 0 3px rgba(72, 99, 246, 0.2);
	}

	.chat-row.bot.feedback-skip .chat-bubble .bubble-content {
		background: rgba(203, 213, 225, 0.28);
		border: 1px solid rgba(148, 163, 184, 0.5);
		color: #334155;
	}

	.chat-row.user .chat-bubble .bubble-content {
		background: rgba(255, 211, 130, 0.2);
		border: 1px solid rgba(245, 158, 11, 0.45);
		color: #92400e;
		max-width: 320px;
	}

	.avatar {
		width: 40px;
		height: 40px;
		border-radius: 50%;
		background: rgba(209, 213, 219, 0.6);
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.8rem;
		font-weight: 600;
		color: #475569;
		box-shadow: 0 4px 10px rgba(15, 23, 42, 0.12);
	}

	.avatar.bot {
		background: rgba(59, 130, 246, 0.18);
	}

	.avatar.bot img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		border-radius: 50%;
	}

	.avatar.user {
		background: rgba(255, 193, 7, 0.4);
		color: #7c3700;
	}

	.chat-input-card {
		width: 100%;
		max-width: 720px;
		display: grid;
		gap: 0.85rem;
		padding: 1.3rem;
		border-radius: 18px;
		border: 1px solid rgba(209, 213, 219, 0.65);
		background: rgba(255, 255, 255, 0.96);
		box-shadow: 0 12px 28px rgba(15, 23, 42, 0.12);
	}

	.chat-input-card textarea,
	.chat-input-card input {
		width: 100%;
		border-radius: 14px;
		border: 1px solid rgba(209, 213, 219, 0.85);
		padding: 0.85rem 1rem;
		font-size: 1rem;
		background: rgba(255, 255, 255, 0.98);
		transition: border-color 0.2s ease, box-shadow 0.2s ease;
	}

	.chat-input-card textarea:focus,
	.chat-input-card input:focus {
		outline: none;
		border-color: rgba(59, 130, 246, 0.6);
		box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.25);
	}

	.chat-actions {
		display: flex;
		justify-content: flex-end;
		gap: 0.85rem;
	}

	.choices {
		display: grid;
		gap: 0.6rem;
	}

	.choices.compact label {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.75rem 1rem;
		border-radius: 12px;
		border: 1px solid rgba(209, 213, 219, 0.75);
		background: rgba(255, 255, 255, 0.95);
		cursor: pointer;
		transition: border-color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
	}

	.choices.compact label:hover {
		border-color: rgba(59, 130, 246, 0.55);
		box-shadow: 0 6px 16px rgba(59, 130, 246, 0.25);
		transform: translateY(-1px);
	}

	.choices.compact input[type='radio'] {
		accent-color: #2563eb;
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
		gap: 1.5rem;
	}

	.grade-summary p {
		margin: 0;
		color: #374151;
	}

	.detail-list {
		list-style: none;
		margin: 1rem 0 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.detail-list li {
		padding: 0.75rem 1rem;
		border-radius: 14px;
		background: rgba(252, 211, 77, 0.1);
		display: grid;
		gap: 0.35rem;
	}

	.detail-list li div {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.detail-list li.incorrect {
		background: rgba(248, 113, 113, 0.12);
		border: 1px solid rgba(239, 68, 68, 0.2);
	}

	.level-summary ul {
		list-style: none;
		margin: 1rem 0 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.level-summary li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 0.6rem 0.85rem;
		border-radius: 12px;
		background: rgba(219, 234, 254, 0.55);
	}

	.summary-card {
		gap: 1rem;
	}

	.summary-body {
		display: grid;
		gap: 1rem;
	}

	.summary-intro {
		padding: 0.85rem 1rem;
		border-radius: 14px;
		background: rgba(59, 130, 246, 0.08);
		color: #1d4ed8;
		font-weight: 600;
	}

	.summary-intro ul {
		margin: 0;
		padding-left: 1.1rem;
		display: grid;
		gap: 0.4rem;
	}

	.summary-intro li {
		list-style: disc;
		line-height: 1.5;
	}

	.summary-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 1rem;
	}

	.summary-item {
		border-radius: 16px;
		padding: 1rem 1.1rem;
		display: grid;
		gap: 0.6rem;
		background: rgba(255, 255, 255, 0.9);
		border: 1px solid rgba(231, 231, 239, 0.8);
		box-shadow: 0 8px 18px rgba(79, 70, 229, 0.08);
	}

	.summary-item header {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
	}

	.summary-item h3 {
		margin: 0;
		font-size: 1rem;
		color: #312e81;
	}

	.summary-item .accuracy {
		font-weight: 700;
		color: #4338ca;
	}

	.summary-item .concept {
		margin: 0;
		color: #1f2937;
		line-height: 1.5;
		font-size: 0.95rem;
	}

	.summary-item footer {
		display: flex;
		justify-content: space-between;
		align-items: center;
		font-size: 0.85rem;
		color: #4b5563;
	}

	.summary-item.need-review {
		background: rgba(254, 240, 138, 0.32);
		border-color: rgba(250, 204, 21, 0.6);
	}

	.summary-item.need-review .accuracy {
		color: #b45309;
	}

	.summary-item.need-review .concept {
		color: #92400e;
	}

	.summary-item.need-review footer em {
		color: #b45309;
		font-style: normal;
		font-weight: 600;
	}

	.summary-item.mastered footer em {
		color: #047857;
		font-style: normal;
		font-weight: 600;
	}

	.alert {
		border-radius: 18px;
		padding: 1.25rem 1.5rem;
		display: flex;
		flex-direction: column;
			gap: 0.5rem;
		}

	.alert.error {
		background: rgba(254, 226, 226, 0.85);
		border: 1px solid rgba(239, 68, 68, 0.3);
		color: #991b1b;
	}

	.alert strong {
		font-size: 1rem;
	}

	.grid .card {
		min-height: 240px;
	}

	@media (max-width: 920px) {
		.hero {
			grid-template-columns: 1fr;
			text-align: center;
		}

		.actions {
			justify-content: center;
			flex-wrap: wrap;
		}

		.hero-visual img {
			width: 180px;
			height: 180px;
		}

		.sun {
			width: 180px;
			height: 180px;
		}
	}

	@media (max-width: 640px) {
		.page {
			padding: 2rem 1rem 3rem;
			gap: 1.5rem;
		}

		.card {
			padding: 1.25rem;
		}

		.actions {
			flex-direction: column;
		}

		.chat-actions {
			flex-direction: column;
			align-items: stretch;
		}
	}
</style>