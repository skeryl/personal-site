import { describe, expect, it } from 'vitest';
import {
	activePlayers,
	addPlayer,
	applySpin,
	createGame,
	currentPlayer,
	decodeClientMessage,
	decodeServerMessage,
	encode,
	GameController,
	GameError,
	GameStateSchema,
	removePlayer,
	rollFace,
	startGame,
	type GameState
} from '@sc/dreidel';

function table(names: string[], startingGelt = 10): GameState {
	let state = createGame(startingGelt);
	for (const n of names) state = addPlayer(state, { id: n, name: n });
	return state;
}

describe('dreidel rules', () => {
	it('antes one from everyone on start and hands the first turn to the host', () => {
		const state = startGame(table(['a', 'b', 'c']));
		expect(state.phase).toBe('playing');
		expect(state.pot).toBe(3);
		expect(state.players.map((p) => p.gelt)).toEqual([9, 9, 9]);
		expect(currentPlayer(state)?.id).toBe('a');
		expect(state.hostId).toBe('a');
	});

	it('refuses to start with one player', () => {
		expect(() => startGame(table(['a']))).toThrow(GameError);
	});

	it('nun does nothing and passes the turn', () => {
		const before = startGame(table(['a', 'b']));
		const after = applySpin(before, 'a', 'nun');
		expect(after.pot).toBe(before.pot);
		expect(currentPlayer(after)?.id).toBe('b');
		expect(after.lastSpin).toMatchObject({ playerId: 'a', face: 'nun', delta: 0 });
	});

	it('gimel takes the pot, then everyone re-antes', () => {
		const before = startGame(table(['a', 'b', 'c']));
		const after = applySpin(before, 'a', 'gimel');
		// a took 3, then paid 1 back in with everyone else.
		expect(after.players.find((p) => p.id === 'a')?.gelt).toBe(9 + 3 - 1);
		expect(after.pot).toBe(3);
		expect(after.round).toBe(2);
	});

	it('hey takes half rounded up', () => {
		let state = startGame(table(['a', 'b', 'c']));
		state = applySpin(state, 'a', 'shin'); // pot 4
		state = applySpin(state, 'b', 'shin'); // pot 5
		state = applySpin(state, 'c', 'hey'); // takes 3, pot 2
		expect(state.players.find((p) => p.id === 'c')?.gelt).toBe(9 + 3);
		expect(state.pot).toBe(2);
	});

	it('shin puts one in', () => {
		const state = applySpin(startGame(table(['a', 'b'])), 'a', 'shin');
		expect(state.pot).toBe(3);
		expect(state.players[0].gelt).toBe(8);
	});

	it('refuses spins out of turn or before the game starts', () => {
		expect(() => applySpin(table(['a', 'b']), 'a', 'nun')).toThrow(GameError);
		expect(() => applySpin(startGame(table(['a', 'b'])), 'b', 'nun')).toThrow(GameError);
	});

	it('a player with nothing left is out, and the last one standing wins the pot', () => {
		let state = startGame(table(['a', 'b'], 1));
		// Both anted their only piece: pot 2, both at 0 but still in.
		expect(state.pot).toBe(2);
		expect(activePlayers(state)).toHaveLength(2);
		state = applySpin(state, 'a', 'nun');
		// a spun with nothing and is out; b wins and collects the pot.
		expect(state.phase).toBe('finished');
		expect(state.winnerId).toBe('b');
		expect(state.players.find((p) => p.id === 'b')?.gelt).toBe(2);
		expect(state.pot).toBe(0);
	});

	it('skips players who are out when passing the turn', () => {
		let state = startGame(table(['a', 'b', 'c'], 1));
		state = applySpin(state, 'a', 'gimel'); // a takes 3; pot 0 -> ante: a pays, b and c cannot
		expect(state.phase).toBe('finished');
		expect(state.winnerId).toBe('a');
	});

	it('folds a player who leaves mid-game and moves the turn along', () => {
		let state = startGame(table(['a', 'b', 'c']));
		state = removePlayer(state, 'a');
		expect(state.players.find((p) => p.id === 'a')?.out).toBe(true);
		expect(currentPlayer(state)?.id).toBe('b');
		expect(state.hostId).toBe('b');
	});

	it('rolls every face', () => {
		expect(rollFace(() => 0)).toBe('nun');
		expect(rollFace(() => 0.26)).toBe('gimel');
		expect(rollFace(() => 0.51)).toBe('hey');
		expect(rollFace(() => 0.999)).toBe('shin');
	});

	it('never leaves the game stuck, however the spins fall', () => {
		for (let seed = 0; seed < 50; seed++) {
			let x = seed + 1;
			const random = () => {
				x = (x * 1103515245 + 12345) % 2147483648;
				return x / 2147483648;
			};
			let state = startGame(table(['a', 'b', 'c', 'd'], 3));
			let spins = 0;
			while (state.phase === 'playing' && spins < 2000) {
				const who = currentPlayer(state)!;
				expect(who.out).toBe(false);
				state = applySpin(state, who.id, rollFace(random));
				spins++;
			}
			expect(state.phase).toBe('finished');
			expect(state.winnerId).not.toBeNull();
			const total = state.players.reduce((n, p) => n + p.gelt, 0) + state.pot;
			expect(total).toBe(12);
		}
	});
});

describe('controller', () => {
	it('spins for bots on its own', async () => {
		const controller = new GameController({ autoSpinDelayMs: 1, random: () => 0 });
		controller.addPlayer('me', 'Me');
		const bot = controller.addBot();
		controller.start('me');
		controller.spin('me');
		expect(currentPlayer(controller.state)?.id).toBe(bot);
		await new Promise((r) => setTimeout(r, 20));
		expect(currentPlayer(controller.state)?.id).toBe('me');
		expect(controller.state.log.some((e) => e.kind === 'spin' && e.playerId === bot)).toBe(true);
		controller.dispose();
	});

	it('only lets the host start', () => {
		const controller = new GameController();
		controller.addPlayer('a', 'A');
		controller.addPlayer('b', 'B');
		expect(() => controller.start('b')).toThrow(GameError);
		controller.dispose();
	});
});

describe('protocol', () => {
	it('round-trips client messages and rejects junk', () => {
		expect(decodeClientMessage(encode({ type: 'join', code: 'abcd', name: '  Shane ' }))).toEqual({
			type: 'join',
			code: 'ABCD',
			name: 'Shane'
		});
		expect(decodeClientMessage('{"type":"spin","extra":1}')).toEqual({ type: 'spin' });
		expect(decodeClientMessage('{"type":"nope"}')).toBeNull();
		expect(decodeClientMessage('not json')).toBeNull();
		expect(decodeClientMessage(new Uint8Array([1, 2]))).toBeNull();
	});

	it('describes the real game state', () => {
		const state = applySpin(startGame(table(['a', 'b'])), 'a', 'gimel');
		expect(GameStateSchema.safeParse(state).success).toBe(true);
		const wire = encode({ type: 'state', code: 'ABCD', state });
		expect(decodeServerMessage(wire)).toEqual({ type: 'state', code: 'ABCD', state });
	});
});
