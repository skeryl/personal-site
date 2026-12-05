import {
	decodeServerMessage,
	encode,
	GameController,
	GameError,
	type ClientMessage,
	type GameState
} from '@sc/dreidel';

/*
 * The component talks to a Session and never cares which kind it has. An
 * online session relays every action to the server and mirrors back whatever
 * state the server broadcasts. A local session runs the very same
 * GameController the server does, in this tab, with bots for company.
 */

export type SessionStatus = 'connecting' | 'open' | 'closed';

export interface Snapshot {
	kind: 'online' | 'local';
	status: SessionStatus;
	code: string | null;
	playerId: string | null;
	state: GameState | null;
	error: string | null;
}

export interface Session {
	addBot(): void;
	start(): void;
	spin(): void;
	playAgain(): void;
	leave(): void;
	dismissError(): void;
}

export type Listener = (snapshot: Snapshot) => void;

export type Intent =
	{ type: 'create'; name: string } | { type: 'join'; name: string; code: string };

export function defaultServerUrl(): string {
	if (typeof window === 'undefined') return '';
	if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
		return 'ws://localhost:8000';
	}
	return '';
}

export class OnlineSession implements Session {
	private snapshot: Snapshot = {
		kind: 'online',
		status: 'connecting',
		code: null,
		playerId: null,
		state: null,
		error: null
	};
	private socket: WebSocket | null = null;
	private closedByUs = false;

	constructor(
		url: string,
		intent: Intent,
		private readonly listener: Listener
	) {
		let socket: WebSocket;
		try {
			socket = new WebSocket(url);
		} catch (err) {
			this.update({
				status: 'closed',
				error: err instanceof Error ? err.message : 'That server address is not valid.'
			});
			return;
		}
		this.socket = socket;
		socket.addEventListener('open', () => {
			this.update({ status: 'open' });
			this.send(intent);
		});
		socket.addEventListener('message', (event) => this.receive(event.data));
		socket.addEventListener('close', (event) => {
			if (this.closedByUs) return;
			const why =
				this.snapshot.status === 'connecting'
					? `Could not reach the game server at ${url}.`
					: event.reason || 'The connection to the game server closed.';
			this.update({ status: 'closed', error: why });
		});
		socket.addEventListener('error', () => {
			// 'close' follows and carries the message; nothing to add here.
		});
		this.listener(this.snapshot);
	}

	addBot() {
		this.send({ type: 'addBot' });
	}
	start() {
		this.send({ type: 'start' });
	}
	spin() {
		this.send({ type: 'spin' });
	}
	playAgain() {
		this.send({ type: 'playAgain' });
	}
	leave() {
		this.closedByUs = true;
		if (this.socket && this.socket.readyState === WebSocket.OPEN) {
			this.send({ type: 'leave' });
			this.socket.close(1000, 'left the table');
		} else {
			this.socket?.close();
		}
		this.update({ status: 'closed' });
	}
	dismissError() {
		this.update({ error: null });
	}

	private send(message: ClientMessage) {
		if (this.socket?.readyState === WebSocket.OPEN) {
			this.socket.send(encode(message));
		}
	}

	private receive(raw: unknown) {
		const message = decodeServerMessage(raw);
		if (!message) {
			this.update({ error: 'The server sent something this page could not read.' });
			return;
		}
		switch (message.type) {
			case 'joined':
				this.update({ code: message.code, playerId: message.playerId, error: null });
				break;
			case 'state':
				this.update({ code: message.code, state: message.state });
				break;
			case 'left':
				this.update({ code: null, playerId: null, state: null });
				break;
			case 'error':
				this.update({ error: message.message });
				break;
			case 'pong':
				break;
		}
	}

	private update(patch: Partial<Snapshot>) {
		this.snapshot = { ...this.snapshot, ...patch };
		this.listener(this.snapshot);
	}
}

export const LOCAL_PLAYER_ID = 'you';

export class LocalSession implements Session {
	private readonly controller: GameController;
	private snapshot: Snapshot;
	private readonly unsubscribe: () => void;

	constructor(
		name: string,
		bots: number,
		private readonly listener: Listener
	) {
		this.controller = new GameController();
		this.snapshot = {
			kind: 'local',
			status: 'open',
			code: null,
			playerId: LOCAL_PLAYER_ID,
			state: null,
			error: null
		};
		this.unsubscribe = this.controller.subscribe((state) => this.update({ state }));
		this.guard(() => {
			this.controller.addPlayer(LOCAL_PLAYER_ID, name);
			for (let i = 0; i < bots; i++) this.controller.addBot();
		});
	}

	addBot() {
		this.guard(() => this.controller.addBot());
	}
	start() {
		this.guard(() => this.controller.start(LOCAL_PLAYER_ID));
	}
	spin() {
		this.guard(() => this.controller.spin(LOCAL_PLAYER_ID));
	}
	playAgain() {
		this.guard(() => this.controller.playAgain(LOCAL_PLAYER_ID));
	}
	leave() {
		this.unsubscribe();
		this.controller.dispose();
		this.update({ status: 'closed', state: null, playerId: null });
	}
	dismissError() {
		this.update({ error: null });
	}

	private guard(action: () => void) {
		try {
			action();
			if (this.snapshot.error) this.update({ error: null });
		} catch (err) {
			if (err instanceof GameError) {
				this.update({ error: err.message });
			} else {
				throw err;
			}
		}
	}

	private update(patch: Partial<Snapshot>) {
		this.snapshot = { ...this.snapshot, ...patch };
		this.listener(this.snapshot);
	}
}
