<script lang="ts">
	import { FACES, FACE_INFO, type Face } from '@sc/dreidel';

	interface Props {
		/** The face to settle on; null shows the resting top. */
		face: Face | null;
		/** Changes whenever a new spin lands, even on the same face. */
		seq: number;
		/** True while the server is deciding; the top whirls without landing. */
		pending?: boolean;
	}

	let { face, seq, pending = false }: Props = $props();

	const FACE_ANGLE: Record<Face, number> = { nun: 0, gimel: 90, hey: 180, shin: 270 };
	const SPIN_MS = 1700;

	let rotation = $state(0);
	let landing = $state(false);
	let lastSeq = -1;
	let timer: ReturnType<typeof setTimeout> | undefined;

	$effect(() => {
		if (seq === lastSeq || face === null) return;
		lastSeq = seq;
		// Three full turns, then however much more it takes to show the face
		// that was rolled. Rotating the body by θ brings the face whose own
		// angle is -θ to the front.
		const base = rotation + 1080;
		const extra = (((-FACE_ANGLE[face] - base) % 360) + 360) % 360;
		rotation = base + extra;
		landing = true;
		clearTimeout(timer);
		timer = setTimeout(() => (landing = false), SPIN_MS);
		return () => clearTimeout(timer);
	});
</script>

<div class="scene" class:whirling={pending && !landing} class:landing aria-hidden="true">
	<div class="top" style:--spin-ms="{SPIN_MS}ms">
		<div class="handle"></div>
		<div class="body" style:transform="rotateX(-12deg) rotateY({rotation}deg)">
			{#each FACES as f (f)}
				<div class="face" style:transform="rotateY({FACE_ANGLE[f]}deg) translateZ(2.6rem)">
					<span>{FACE_INFO[f].letter}</span>
				</div>
			{/each}
			<div class="cap"></div>
		</div>
		<div class="point"></div>
	</div>
	<div class="shadow"></div>
</div>

<style>
	.scene {
		position: relative;
		width: 9rem;
		height: 11rem;
		margin: 0 auto;
		perspective: 36rem;
		user-select: none;
	}
	.top {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		transform-origin: 50% 85%;
	}
	.whirling .top {
		animation: whirl 0.28s linear infinite;
	}
	.landing .top {
		animation: wobble var(--spin-ms) ease-out 1;
	}
	.handle {
		width: 0.7rem;
		height: 2.2rem;
		border-radius: 0.35rem 0.35rem 0.1rem 0.1rem;
		background: linear-gradient(90deg, #6b4a2b, #a67a4b 45%, #6b4a2b);
	}
	.body {
		position: relative;
		width: 5.2rem;
		height: 5.2rem;
		transform-style: preserve-3d;
		transition: transform var(--spin-ms) cubic-bezier(0.15, 0.7, 0.2, 1);
	}
	.whirling .body {
		transition: none;
	}
	.face {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		background: linear-gradient(160deg, #1f4e9c, #16386f);
		border: 2px solid #0f2a52;
		box-sizing: border-box;
		font-family: 'Noto Serif Hebrew', 'David', 'Times New Roman', serif;
		font-size: 2.6rem;
		font-weight: 700;
		color: #f6e7b4;
		text-shadow: 0 1px 0 rgba(0, 0, 0, 0.4);
		backface-visibility: hidden;
	}
	.cap {
		position: absolute;
		inset: 0;
		background: #2a62ba;
		border: 2px solid #0f2a52;
		box-sizing: border-box;
		transform: rotateX(90deg) translateZ(2.6rem);
	}
	.point {
		width: 0;
		height: 0;
		border-left: 2.6rem solid transparent;
		border-right: 2.6rem solid transparent;
		border-top: 2.2rem solid #16386f;
		filter: drop-shadow(0 2px 0 #0f2a52);
	}
	.shadow {
		position: absolute;
		left: 50%;
		bottom: -0.2rem;
		width: 5rem;
		height: 0.9rem;
		border-radius: 50%;
		background: rgba(0, 0, 0, 0.18);
		transform: translateX(-50%);
		filter: blur(2px);
	}
	@keyframes whirl {
		from {
			transform: rotate(-3deg);
		}
		50% {
			transform: rotate(3deg);
		}
		to {
			transform: rotate(-3deg);
		}
	}
	@keyframes wobble {
		0% {
			transform: rotate(0deg) translateY(0);
		}
		15% {
			transform: rotate(-9deg) translateY(-0.5rem);
		}
		35% {
			transform: rotate(8deg) translateY(-0.2rem);
		}
		55% {
			transform: rotate(-6deg);
		}
		75% {
			transform: rotate(4deg);
		}
		90% {
			transform: rotate(-1.5deg);
		}
		100% {
			transform: rotate(0deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.body {
			transition-duration: 0.3s;
		}
		.whirling .top,
		.landing .top {
			animation: none;
		}
	}
</style>
