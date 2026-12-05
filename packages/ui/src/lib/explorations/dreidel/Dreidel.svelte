<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { env } from '$env/dynamic/public';
	import {
		currentPlayer,
		FACE_INFO,
		FACES,
		findPlayer,
		MAX_PLAYERS,
		MIN_PLAYERS,
		PlayerNameSchema,
		RoomCodeSchema,
		type GameState,
		type LogEntry,
		type Player
	} from '@sc/dreidel';
	import DreidelTop from './DreidelTop.svelte';
	import {
		defaultServerUrl,
		LocalSession,
		OnlineSession,
		type Session,
		type Snapshot
	} from './session';

	const NAME_KEY = 'dreidel:name';

	let name = $state('');
	let joinCode = $state('');
	let bots = $state(2);
	let serverUrl = $state('');
	let showServer = $state(false);
	let formError: string | null = $state(null);
	let copied = $state(false);

	let session: Session | null = $state(null);
	let snap: Snapshot | null = $state(null);
	/** The state seq when we asked to spin; the top whirls until it moves. */
	let spinRequestedAt: number | null = $state(null);

	const game: GameState | null = $derived.by(() => snap?.state ?? null);
	const me: Player | undefined = $derived.by(() =>
		game && snap?.playerId ? findPlayer(game, snap.playerId) : undefined
	);
	const isHost = $derived.by(() => !!game && !!snap?.playerId && game.hostId === snap.playerId);
	const turn: Player | null = $derived(game ? currentPlayer(game) : null);
	const myTurn = $derived.by(() => !!turn && !!snap && turn.id === snap.playerId);
	const spinPending = $derived(
		spinRequestedAt !== null && game !== null && game.seq === spinRequestedAt
	);
	const winner: Player | undefined = $derived(
		game?.winnerId ? findPlayer(game, game.winnerId) : undefined
	);
	const recentLog: LogEntry[] = $derived(game ? game.log.slice(-8).reverse() : []);
	const humans = $derived(game ? game.players.filter((p) => !p.isBot).length : 0);

	onMount(() => {
		serverUrl = env.PUBLIC_DREIDEL_WS_URL || defaultServerUrl();
		name = window.localStorage.getItem(NAME_KEY) ?? '';
		const fromHash = /table=([A-Za-z]{4})/.exec(window.location.hash);
		if (fromHash) joinCode = fromHash[1].toUpperCase();
	});

	onDestroy(() => session?.leave());

	$effect(() => {
		// A new state arrived; whatever spin was in flight has landed.
		if (game && spinRequestedAt !== null && game.seq !== spinRequestedAt) {
			spinRequestedAt = null;
		}
	});

	function validName(): string | null {
		const parsed = PlayerNameSchema.safeParse(name);
		if (!parsed.success) {
			formError = parsed.error.issues[0]?.message ?? 'Pick a name.';
			return null;
		}
		window.localStorage.setItem(NAME_KEY, parsed.data);
		return parsed.data;
	}

	function onSnapshot(next: Snapshot) {
		snap = next;
	}

	function createTable() {
		const n = validName();
		if (!n) return;
		if (!serverUrl) {
			formError = 'No game server is configured. Open "server" below and enter one.';
			showServer = true;
			return;
		}
		formError = null;
		session = new OnlineSession(serverUrl, { type: 'create', name: n }, onSnapshot);
	}

	function joinTable() {
		const n = validName();
		if (!n) return;
		const code = RoomCodeSchema.safeParse(joinCode);
		if (!code.success) {
			formError = code.error.issues[0]?.message ?? 'Enter a table code.';
			return;
		}
		if (!serverUrl) {
			formError = 'No game server is configured. Open "server" below and enter one.';
			showServer = true;
			return;
		}
		formError = null;
		session = new OnlineSession(serverUrl, { type: 'join', name: n, code: code.data }, onSnapshot);
	}

	function playLocal() {
		const n = validName();
		if (!n) return;
		formError = null;
		session = new LocalSession(n, bots, onSnapshot);
	}

	function leave() {
		session?.leave();
		session = null;
		snap = null;
		spinRequestedAt = null;
	}

	function spin() {
		if (!session || !game || !myTurn || spinPending) return;
		spinRequestedAt = game.seq;
		session.spin();
	}

	async function copyInvite() {
		if (!snap?.code) return;
		const url = `${window.location.origin}${window.location.pathname}#table=${snap.code}`;
		try {
			await navigator.clipboard.writeText(url);
			copied = true;
			setTimeout(() => (copied = false), 1600);
		} catch {
			window.prompt('Copy this link', url);
		}
	}

	function playerName(state: GameState, id: string): string {
		const p = findPlayer(state, id);
		if (!p) return 'someone';
		return p.id === snap?.playerId ? 'You' : p.name;
	}

	function describe(state: GameState, entry: LogEntry): string {
		switch (entry.kind) {
			case 'start':
				return `New game. Everyone starts with ${entry.startingGelt} gelt.`;
			case 'ante':
				return `Round ${entry.round}: everyone antes one. Pot is ${entry.potAfter}.`;
			case 'spin': {
				const who = playerName(state, entry.playerId);
				const face = FACE_INFO[entry.face].name;
				if (entry.delta > 0) return `${who} spun ${face} and took ${entry.delta}.`;
				if (entry.delta < 0) return `${who} spun ${face} and put one in.`;
				return `${who} spun ${face}. Nothing happens.`;
			}
			case 'out':
				return `${playerName(state, entry.playerId)} ${entry.playerId === snap?.playerId ? 'are' : 'is'} out of gelt.`;
			case 'win':
				return `${playerName(state, entry.playerId)} ${entry.playerId === snap?.playerId ? 'win' : 'wins'} with ${entry.gelt} gelt.`;
		}
	}

	function spinSummary(state: GameState): string {
		const last = state.lastSpin;
		if (!last) return '';
		const who = playerName(state, last.playerId);
		const info = FACE_INFO[last.face];
		const verb = last.playerId === snap?.playerId ? 'spin' : 'spins';
		if (last.delta > 0)
			return `${who} ${verb} ${info.name}: ${last.delta === 1 ? 'one piece' : `${last.delta} pieces`} from the pot.`;
		if (last.delta < 0) return `${who} ${verb} ${info.name}: one piece into the pot.`;
		if (last.face === 'shin') return `${who} ${verb} ${info.name} with nothing left to put in.`;
		return `${who} ${verb} ${info.name}. Nothing happens.`;
	}
</script>

<article class="dreidel mx-auto max-w-3xl">
	<p>
		A dreidel is a four-sided top. During Hanukkah it is spun for gelt, the chocolate coins (or
		nuts, or pennies, or whatever is on the table) that everyone has anted into the pot. The letters
		on its sides are the first letters of <em>nes gadol haya sham</em>, "a great miracle happened
		there", and in the game they stand for Yiddish words that say what the spin did.
	</p>

	<table class="rules">
		<thead>
			<tr>
				<th scope="col">Face</th>
				<th scope="col">Letter</th>
				<th scope="col">Stands for</th>
				<th scope="col">Rule</th>
			</tr>
		</thead>
		<tbody>
			{#each FACES as f (f)}
				<tr>
					<td class="letter" lang="he">{FACE_INFO[f].letter}</td>
					<td>{FACE_INFO[f].name}</td>
					<td class="text-theme-text-secondary">{FACE_INFO[f].word}</td>
					<td>{FACE_INFO[f].rule}</td>
				</tr>
			{/each}
		</tbody>
	</table>

	<p>
		Everyone puts one piece in to start, and again whenever the pot is down to one piece or empty.
		Run out of gelt when a payment comes due and you are out. The last player holding gelt wins the
		table.
	</p>

	<section class="panel" aria-live="polite">
		{#if !session || !snap || snap.status === 'closed'}
			{#if snap?.error}
				<div class="notice error">
					<span>{snap.error}</span>
					<button class="link" type="button" onclick={leave}>dismiss</button>
				</div>
			{/if}
			<div class="lobby">
				<label class="field">
					<span>Your name</span>
					<input
						type="text"
						maxlength="24"
						bind:value={name}
						placeholder="e.g. Shane"
						autocomplete="nickname"
						onkeydown={(e) => e.key === 'Enter' && createTable()}
					/>
				</label>
				<div class="modes">
					<div class="mode">
						<h3>Play with friends</h3>
						<p class="hint">
							Open a table and send the code around. Every spin is rolled by the server, so nobody's
							browser gets to pick its own luck.
						</p>
						<button class="btn primary" type="button" onclick={createTable}>Open a table</button>
						<div class="join">
							<input
								type="text"
								maxlength="4"
								bind:value={joinCode}
								placeholder="CODE"
								aria-label="Table code"
								class="code-input"
								onkeydown={(e) => e.key === 'Enter' && joinTable()}
							/>
							<button class="btn" type="button" onclick={joinTable}>Join</button>
						</div>
					</div>
					<div class="mode">
						<h3>Play against the house</h3>
						<p class="hint">
							The same rules engine the server runs, in this tab, against a few bots. No connection
							needed.
						</p>
						<label class="field inline">
							<span>Bots</span>
							<input type="number" min="1" max={MAX_PLAYERS - 1} bind:value={bots} />
						</label>
						<button class="btn" type="button" onclick={playLocal}>Spin offline</button>
					</div>
				</div>
				{#if formError}
					<p class="notice error">{formError}</p>
				{/if}
				<details class="server" bind:open={showServer}>
					<summary>server</summary>
					<label class="field">
						<span>WebSocket address</span>
						<input type="url" bind:value={serverUrl} placeholder="wss://dreidel.example.com" />
					</label>
				</details>
			</div>
		{:else if snap.status === 'connecting'}
			<p class="connecting">Connecting to {serverUrl}…</p>
			<button class="btn" type="button" onclick={leave}>Cancel</button>
		{:else if game}
			<header class="table-head">
				<div>
					{#if snap.kind === 'online' && snap.code}
						<span class="label">Table</span>
						<span class="table-code">{snap.code}</span>
						<button class="link" type="button" onclick={copyInvite}>
							{copied ? 'copied!' : 'copy invite link'}
						</button>
					{:else}
						<span class="label">Offline table</span>
					{/if}
				</div>
				<button class="btn small" type="button" onclick={leave}>Leave</button>
			</header>

			{#if snap.error}
				<div class="notice error">
					<span>{snap.error}</span>
					<button class="link" type="button" onclick={() => session?.dismissError()}>dismiss</button
					>
				</div>
			{/if}

			<ul class="players">
				{#each game.players as p (p.id)}
					<li
						class="player"
						class:current={turn?.id === p.id}
						class:out={p.out}
						class:me={p.id === snap.playerId}
					>
						<div class="who">
							<span class="name">{p.name}</span>
							<span class="badges">
								{#if p.id === snap.playerId}<span class="badge">you</span>{/if}
								{#if p.id === game.hostId}<span class="badge">host</span>{/if}
								{#if p.isBot}<span class="badge">bot</span>{/if}
								{#if !p.connected && !p.isBot}<span class="badge warn">offline</span>{/if}
								{#if p.out}<span class="badge warn">out</span>{/if}
							</span>
						</div>
						{#if game.phase !== 'lobby'}
							<div class="gelt" aria-label="{p.gelt} gelt">
								<span class="count">{p.gelt}</span>
								<span class="coins" aria-hidden="true">
									{#each Array.from({ length: Math.min(p.gelt, 24) }) as _, i (i)}<i></i>{/each}
								</span>
							</div>
						{/if}
					</li>
				{/each}
			</ul>

			{#if game.phase === 'lobby'}
				<div class="stage lobby-stage">
					<p>
						{game.players.length} of {MAX_PLAYERS} seats taken.
						{#if game.players.length < MIN_PLAYERS}
							Need {MIN_PLAYERS - game.players.length} more to start.
						{/if}
					</p>
					{#if isHost}
						<div class="actions">
							<button
								class="btn"
								type="button"
								disabled={game.players.length >= MAX_PLAYERS}
								onclick={() => session?.addBot()}>Add a bot</button
							>
							<button
								class="btn primary"
								type="button"
								disabled={game.players.length < MIN_PLAYERS}
								onclick={() => session?.start()}>Start</button
							>
						</div>
					{:else}
						<p class="hint">Waiting for {playerName(game, game.hostId ?? '')} to start the game.</p>
					{/if}
				</div>
			{:else}
				<div class="stage">
					<div class="pot">
						<span class="label">Pot</span>
						<span class="count">{game.pot}</span>
					</div>
					<DreidelTop face={game.lastSpin?.face ?? null} seq={game.seq} pending={spinPending} />
					<p class="result">
						{#if game.phase === 'finished'}
							{#if winner}
								{winner.id === snap.playerId ? 'You win' : `${winner.name} wins`} the table with
								{winner.gelt} gelt.
							{:else}
								Nobody is left standing.
							{/if}
						{:else if spinPending}
							Spinning…
						{:else if game.lastSpin}
							{spinSummary(game)}
						{:else}
							Round {game.round}. Everyone has anted.
						{/if}
					</p>
					<div class="actions">
						{#if game.phase === 'playing'}
							{#if me?.out}
								<p class="hint">You are out. Watch how it ends.</p>
							{:else if myTurn}
								<button class="btn primary big" type="button" disabled={spinPending} onclick={spin}
									>Spin</button
								>
							{:else if turn}
								<p class="hint">
									{turn.name}'s turn{turn.isBot || !turn.connected ? ' (spinning for them)' : ''}.
								</p>
							{/if}
						{:else if isHost}
							<button class="btn primary" type="button" onclick={() => session?.playAgain()}
								>Play again</button
							>
						{:else}
							<p class="hint">Waiting for the host to deal again.</p>
						{/if}
					</div>
				</div>

				<ol class="log" aria-label="Game log">
					{#each recentLog as entry (entry.seq)}
						<li class:spin={entry.kind === 'spin'}>{describe(game, entry)}</li>
					{/each}
				</ol>
			{/if}

			{#if snap.kind === 'online' && humans === 1 && game.phase === 'lobby'}
				<p class="hint center">Nobody else is here yet. Share the code, or add a bot or two.</p>
			{/if}
		{/if}
	</section>

	<h2>How it is built</h2>
	<p>
		The rules live in one small TypeScript package with no dependencies beyond
		<code>zod</code>: pure functions from a game state and a spin to the next state, plus a
		controller that owns a table and spins on behalf of bots and players who have dropped off. The
		game server, a Node process behind a WebSocket, holds one controller per table and rolls every
		spin itself, so the browser only ever asks to spin and is told what happened. The offline mode
		above is that same controller running in this tab, which is what lets the page work with the
		server down.
	</p>
	<p>
		Messages in both directions are <code>zod</code> schemas shared by both ends, so the server
		rejects anything malformed and the page rejects anything it does not understand. The server is
		deployed on <a href="https://letsdisco.dev" rel="noopener">Disco</a> from this same repository, and
		its Caddy proxy passes the WebSocket upgrade straight through.
	</p>
</article>

<style>
	.dreidel {
		--blue: #1f4e9c;
		--gold: #c9a227;
	}
	.rules {
		width: 100%;
		margin: 0.5rem 0 0.75rem;
		border-collapse: collapse;
		font-size: 0.95rem;
	}
	.rules th,
	.rules td {
		text-align: left;
		padding: 0.4rem 0.6rem;
		border-bottom: 1px solid var(--color-border);
		vertical-align: top;
	}
	.rules th {
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--color-text-muted);
	}
	.rules .letter {
		font-size: 1.5rem;
		line-height: 1;
		color: var(--blue);
		font-weight: 700;
	}

	.panel {
		margin: 1.25rem 0 1.75rem;
		padding: 1.25rem;
		border: 1px solid var(--color-border);
		border-radius: 0.75rem;
		background: var(--card-bg);
		box-shadow: var(--card-shadow);
	}
	.lobby {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}
	.modes {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 1rem;
	}
	@media (max-width: 639px) {
		.modes {
			grid-template-columns: 1fr;
		}
	}
	.mode {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		padding: 1rem;
		border: 1px solid var(--color-border);
		border-radius: 0.5rem;
		background: var(--color-surface-secondary);
	}
	.mode h3 {
		margin: 0;
		font-size: 1rem;
	}
	.hint {
		margin: 0;
		padding: 0;
		font-size: 0.875rem;
		color: var(--color-text-secondary);
	}
	.hint.center {
		text-align: center;
		margin-top: 0.75rem;
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		font-size: 0.75rem;
		font-weight: 700;
	}
	.field.inline {
		flex-direction: row;
		align-items: center;
		gap: 0.6rem;
	}
	.field input,
	.code-input {
		font-size: 1rem;
		font-weight: 400;
		padding: 0.45rem 0.65rem;
		border: 1px solid var(--color-border-strong);
		border-radius: 0.4rem;
		background: var(--color-surface-secondary);
		color: var(--color-text);
	}
	.field.inline input {
		width: 4.5rem;
	}
	.join {
		display: flex;
		gap: 0.5rem;
	}
	.code-input {
		width: 6.5rem;
		text-transform: uppercase;
		letter-spacing: 0.2em;
		font-family: ui-monospace, monospace;
	}
	.server summary {
		cursor: pointer;
		font-size: 0.75rem;
		color: var(--color-text-muted);
	}
	.server .field {
		margin-top: 0.5rem;
	}

	.btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		padding: 0.5rem 1rem;
		border-radius: 0.4rem;
		border: 1px solid var(--color-border-strong);
		background: var(--color-surface-secondary);
		color: var(--color-text);
		font-weight: 600;
		cursor: pointer;
		transition:
			background 0.15s,
			transform 0.1s;
	}
	.btn:hover:not(:disabled) {
		background: var(--color-surface-active);
	}
	.btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.btn.primary {
		background: var(--blue);
		border-color: var(--blue);
		color: #fff;
	}
	.btn.primary:hover:not(:disabled) {
		background: #16386f;
	}
	.btn.small {
		padding: 0.3rem 0.7rem;
		font-size: 0.85rem;
	}
	.btn.big {
		padding: 0.8rem 2.4rem;
		font-size: 1.15rem;
		border-radius: 999px;
		box-shadow: 0 4px 14px rgba(31, 78, 156, 0.3);
	}
	.btn.big:active:not(:disabled) {
		transform: translateY(1px) scale(0.98);
	}
	.link {
		background: none;
		border: none;
		padding: 0;
		font-size: 0.8rem;
		text-decoration: underline;
		color: var(--color-text-secondary);
		cursor: pointer;
	}
	.notice {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.5rem 0.75rem;
		border-radius: 0.4rem;
		font-size: 0.875rem;
		margin: 0 0 0.75rem;
	}
	.notice.error {
		background: rgba(220, 38, 38, 0.08);
		color: var(--color-accent-danger);
	}
	.connecting {
		margin: 0 0 0.75rem;
	}

	.table-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		margin-bottom: 1rem;
	}
	.table-head .label,
	.pot .label {
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.1em;
		color: var(--color-text-muted);
		margin-right: 0.5rem;
	}
	.table-code {
		font-family: ui-monospace, monospace;
		font-size: 1.4rem;
		font-weight: 700;
		letter-spacing: 0.25em;
		margin-right: 0.75rem;
	}

	.players {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
		gap: 0.6rem;
	}
	.player {
		padding: 0.6rem 0.75rem;
		border: 1px solid var(--color-border);
		border-radius: 0.5rem;
		background: var(--color-surface-secondary);
		transition:
			border-color 0.2s,
			box-shadow 0.2s;
	}
	.player.current {
		border-color: var(--blue);
		box-shadow: 0 0 0 2px rgba(31, 78, 156, 0.25);
	}
	.player.out {
		opacity: 0.55;
	}
	.who {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0.4rem;
	}
	.name {
		font-weight: 600;
	}
	.badges {
		display: inline-flex;
		gap: 0.25rem;
	}
	.badge {
		font-size: 0.65rem;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		padding: 0.05rem 0.35rem;
		border-radius: 999px;
		background: var(--color-tag-bg);
		color: var(--color-tag-text);
	}
	.badge.warn {
		background: rgba(220, 38, 38, 0.1);
		color: var(--color-accent-danger);
	}
	.gelt {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-top: 0.4rem;
	}
	.gelt .count {
		font-variant-numeric: tabular-nums;
		font-weight: 700;
		min-width: 1.5rem;
	}
	.coins {
		display: flex;
		flex-wrap: wrap;
		gap: 2px;
	}
	.coins i {
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: radial-gradient(circle at 35% 35%, #f3d77a, var(--gold) 60%, #8a6d12);
	}

	.stage {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.75rem;
		margin: 1.25rem 0 1rem;
		text-align: center;
	}
	.lobby-stage p {
		margin: 0;
	}
	.pot {
		display: flex;
		align-items: baseline;
		gap: 0.25rem;
	}
	.pot .count {
		font-size: 2rem;
		font-weight: 700;
		color: var(--gold);
		font-variant-numeric: tabular-nums;
	}
	.result {
		min-height: 1.5rem;
		margin: 0;
		padding: 0;
		font-size: 1.05rem;
	}
	.actions {
		display: flex;
		gap: 0.75rem;
		align-items: center;
		justify-content: center;
		min-height: 2.5rem;
	}
	.log {
		list-style: none;
		margin: 0.5rem 0 0;
		padding: 0.75rem 0 0;
		border-top: 1px solid var(--color-border);
		font-size: 0.85rem;
		color: var(--color-text-secondary);
	}
	.log li {
		padding: 0.15rem 0;
	}
	.log li:first-child {
		color: var(--color-text);
	}
</style>
