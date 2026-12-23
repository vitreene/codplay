import type { SceneDoc } from 'codplay/scene/types';

const VOICE_SRC = '/assets/1_7b_e.mp3';
const MUSIC_SRC = '/assets/9gifwDnc_k.mp3';

/** Moment where the music is cut in two: the first part ends here, the second one starts here. */
const MUSIC_SPLIT_MS = 6_000;

/** Declares the voice, a second master voice over its end, the music and its second part on the same timeline. */
export function createScene(): SceneDoc {
	return {
		id: 'sound-scene',
		stories: {
			main: {
				id: 'main',
				initial: { move: '@root' },
				persos: [
					{
						id: 'caption',
						type: 'tag',
						initial: {
							tag: 'p',
							content: 'Voix master · seconde voix master en recouvrement · musique baissée pendant la voix · musique scindée',
							move: '@root',
							attr: { id: 'sound-caption' },
						},
						actions: {},
					},
					{
						id: 'voice',
						type: 'sound',
						initial: { src: VOICE_SRC, sync: 'master' },
						actions: { 'voice:start': { broadcast: { type: 'START' } } },
					},
					{
						// A second master voice over the end of the first one: both play, the clock goes on.
						id: 'voice-reply',
						type: 'sound',
						initial: { src: VOICE_SRC, sync: 'master' },
						actions: { 'voice-reply:start': { broadcast: { type: 'START', endAt: 3_000 } } },
					},
					{
						id: 'music-a',
						type: 'sound',
						initial: { src: MUSIC_SRC },
						actions: {
							// A fade in, then the first part of the music, which ends at the cut.
							'music-a:start': {
								broadcast: {
									type: 'START',
									endAt: MUSIC_SPLIT_MS,
									transition: { volume: { from: 0, to: 1, duration: 800 } },
								},
							},
							'music:duck': { broadcast: { transition: { volume: { to: 0.25, duration: 500, ease: 'outQuad' } } } },
							'music:rise': { broadcast: { transition: { volume: { to: 1, duration: 800, ease: 'inOutQuad' } } } },
						},
					},
					{
						id: 'music-b',
						type: 'sound',
						// Under the voice, the second part starts low; the rise starts from this initial volume.
						initial: { src: MUSIC_SRC, volume: 0.25 },
						actions: {
							// The same source, from the cut: the music resumes after a silence.
							'music-b:start': { broadcast: { type: 'START', startAt: MUSIC_SPLIT_MS } },
							'music:rise': { broadcast: { transition: { volume: { to: 1, duration: 800, ease: 'inOutQuad' } } } },
						},
					},
				],
				eventimes: [
					{ name: 'music-a:start', startAt: 0 },
					{ name: 'voice:start', startAt: 1_000 },
					{ name: 'music:duck', startAt: 1_000 },
					{ name: 'music-b:start', startAt: 9_000 },
					{ name: 'music:rise', startAt: 12_000 },
					{ name: 'voice-reply:start', startAt: 15_000 },
				],
			},
		},
		eventimes: [{ name: 'sequence:end', startAt: 19_000 }],
	};
}
