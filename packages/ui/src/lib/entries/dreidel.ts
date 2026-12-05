import { type Post, PostType } from '@sc/model';
import Dreidel from '$lib/explorations/dreidel.svelte';

const post: Post = {
	summary: {
		id: 'dreidel',
		tags: ['game', 'multiplayer', 'websockets', 'hanukkah', 'simulation'],
		title: 'Dreidel',
		subtitle: 'Spin for gelt with friends over a WebSocket, or against the house.',
		timestamp: new Date(2026, 11, 5),
		type: PostType.exploration
	},
	content: () => Dreidel
};

export default post;
