/**
 * The eight moods of TalkingHead (`animMoods`, talkinghead.mjs l. 418-624):
 * morph baseline plus idle animations. Generated from the source, with the
 * option defaults `avatarIdleEyeContact` 0.2, `avatarIdleHeadMove` 0.5,
 * `avatarSpeakingEyeContact` 0.5 and `avatarSpeakingHeadMove` 0.5 resolved.
 * The `speech` settings of each mood are not used (no speech synthesis here).
 *
 * Attribution: TalkingHead by Mika Suominen (met4citizen), MIT.
 * Source: https://github.com/met4citizen/TalkingHead (commit 7dfb8c08)
 */
import type { MoodTemplate } from '../anim/anim-template'

/** TalkingHead moods, keyed by name. */
export const TH_MOODS: Readonly<Record<string, MoodTemplate>> = {
  neutral: {
    baseline: { eyesLookDown: 0.1 },
    anims: [
      { name: 'breathing', delay: 1500, dt: [1200, 500, 1000], vs: { chestInhale: [0.5, 0.5, 0] } },
      {
        name: 'pose',
        alt: [
          { p: 0.5, delay: [5000, 30000], vs: { pose: ['side'] } },
          {
            p: 0.3,
            delay: [5000, 30000],
            vs: { pose: ['hip'] },
            variants: { M: { delay: [5000, 30000], vs: { pose: ['wide'] } } },
          },
          { delay: [5000, 30000], vs: { pose: ['straight'] } },
        ],
      },
      {
        name: 'head',
        variants: {
          idle: {
            delay: [0, 1000],
            dt: [[200, 5000]],
            vs: { bodyRotateX: [[-0.04, 0.1]], bodyRotateY: [[-0.3, 0.3]], bodyRotateZ: [[-0.08, 0.08]] },
          },
          speaking: {
            dt: [[0, 1000, 0]],
            vs: { bodyRotateX: [[-0.05, 0.15, 1, 2]], bodyRotateY: [[-0.1, 0.1]], bodyRotateZ: [[-0.1, 0.1]] },
          },
        },
      },
      {
        name: 'eyes',
        variants: {
          idle: {
            alt: [
              {
                p: 0.2,
                delay: [200, 5000],
                dt: [200, [2000, 5000], [3000, 10000, 1, 2]],
                vs: { headMove: [0.5], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]], eyeContact: [null, 1] },
              },
              {
                delay: [200, 5000],
                dt: [200, [2000, 5000, 1, 2]],
                vs: { headMove: [0.5], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]] },
              },
            ],
          },
          speaking: {
            alt: [
              {
                p: 0.5,
                delay: [200, 5000],
                dt: [0, [3000, 10000, 1, 2], [2000, 5000]],
                vs: {
                  eyeContact: [1, null],
                  headMove: [null, 0.5, null],
                  eyesRotateY: [null, [-0.6, 0.6]],
                  eyesRotateX: [null, [-0.2, 0.6]],
                },
              },
              {
                delay: [200, 5000],
                dt: [200, [2000, 5000, 1, 2]],
                vs: { headMove: [0.5, null], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]] },
              },
            ],
          },
        },
      },
      {
        name: 'blink',
        alt: [
          {
            p: 0.85,
            delay: [1000, 8000, 1, 2],
            dt: [50, [100, 300], 100],
            vs: { eyeBlinkLeft: [1, 1, 0], eyeBlinkRight: [1, 1, 0] },
          },
          {
            delay: [1000, 4000, 1, 2],
            dt: [50, [100, 200], 100, [10, 400, 0], 50, [100, 200], 100],
            vs: { eyeBlinkLeft: [1, 1, 0, 0, 1, 1, 0], eyeBlinkRight: [1, 1, 0, 0, 1, 1, 0] },
          },
        ],
      },
      {
        name: 'mouth',
        delay: [1000, 5000],
        dt: [[100, 500], [100, 5000, 2]],
        vs: {
          mouthRollLower: [[0, 0.3, 2]],
          mouthRollUpper: [[0, 0.3, 2]],
          mouthStretchLeft: [[0, 0.3]],
          mouthStretchRight: [[0, 0.3]],
          mouthPucker: [[0, 0.3]],
        },
      },
      {
        name: 'misc',
        delay: [100, 5000],
        dt: [[100, 500], [1000, 5000, 2]],
        vs: {
          eyeSquintLeft: [[0, 0.3, 2]],
          eyeSquintRight: [[0, 0.3, 2]],
          browInnerUp: [[0, 0.3, 2]],
          browOuterUpLeft: [[0, 0.3, 2]],
          browOuterUpRight: [[0, 0.3, 2]],
        },
      },
    ],
  },
  happy: {
    baseline: { mouthSmile: 0.2, eyesLookDown: 0.1 },
    anims: [
      { name: 'breathing', delay: 1500, dt: [1200, 500, 1000], vs: { chestInhale: [0.5, 0.5, 0] } },
      {
        name: 'pose',
        variants: {
          idle: {
            alt: [
              { p: 0.6, delay: [5000, 30000], vs: { pose: ['side'] } },
              {
                p: 0.2,
                delay: [5000, 30000],
                vs: { pose: ['hip'] },
                variants: { M: { delay: [5000, 30000], vs: { pose: ['side'] } } },
              },
              { p: 0.1, delay: [5000, 30000], vs: { pose: ['straight'] } },
              { delay: [5000, 10000], vs: { pose: ['wide'] } },
              { delay: [1000, 3000], vs: { pose: ['turn'] } },
            ],
          },
          speaking: {
            alt: [
              { p: 0.4, delay: [5000, 30000], vs: { pose: ['side'] } },
              { p: 0.4, delay: [5000, 30000], vs: { pose: ['straight'] } },
              {
                delay: [5000, 20000],
                vs: { pose: ['hip'] },
                variants: { M: { delay: [5000, 30000], vs: { pose: ['wide'] } } },
              },
            ],
          },
        },
      },
      {
        name: 'head',
        variants: {
          idle: {
            dt: [[1000, 5000]],
            vs: { bodyRotateX: [[-0.04, 0.1]], bodyRotateY: [[-0.3, 0.3]], bodyRotateZ: [[-0.08, 0.08]] },
          },
          speaking: {
            dt: [[0, 1000, 0]],
            vs: { bodyRotateX: [[-0.05, 0.15, 1, 2]], bodyRotateY: [[-0.1, 0.1]], bodyRotateZ: [[-0.1, 0.1]] },
          },
        },
      },
      {
        name: 'eyes',
        variants: {
          idle: {
            alt: [
              {
                p: 0.2,
                delay: [200, 5000],
                dt: [200, [2000, 5000], [3000, 10000, 1, 2]],
                vs: { headMove: [0.5], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]], eyeContact: [null, 1] },
              },
              {
                delay: [200, 5000],
                dt: [200, [2000, 5000, 1, 2]],
                vs: { headMove: [0.5], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]] },
              },
            ],
          },
          speaking: {
            alt: [
              {
                p: 0.5,
                delay: [200, 5000],
                dt: [0, [3000, 10000, 1, 2], [2000, 5000]],
                vs: {
                  eyeContact: [1, null],
                  headMove: [null, 0.5, null],
                  eyesRotateY: [null, [-0.6, 0.6]],
                  eyesRotateX: [null, [-0.2, 0.6]],
                },
              },
              {
                delay: [200, 5000],
                dt: [200, [2000, 5000, 1, 2]],
                vs: { headMove: [0.5, null], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]] },
              },
            ],
          },
        },
      },
      {
        name: 'blink',
        alt: [
          {
            p: 0.85,
            delay: [1000, 8000, 1, 2],
            dt: [50, [100, 300], 100],
            vs: { eyeBlinkLeft: [1, 1, 0], eyeBlinkRight: [1, 1, 0] },
          },
          {
            delay: [1000, 4000, 1, 2],
            dt: [50, [100, 200], 100, [10, 400, 0], 50, [100, 200], 100],
            vs: { eyeBlinkLeft: [1, 1, 0, 0, 1, 1, 0], eyeBlinkRight: [1, 1, 0, 0, 1, 1, 0] },
          },
        ],
      },
      {
        name: 'mouth',
        delay: [1000, 5000],
        dt: [[100, 500], [100, 5000, 2]],
        vs: {
          mouthLeft: [[0, 0.3, 2]],
          mouthSmile: [[0, 0.2, 3]],
          mouthRollLower: [[0, 0.3, 2]],
          mouthRollUpper: [[0, 0.3, 2]],
          mouthStretchLeft: [[0, 0.3]],
          mouthStretchRight: [[0, 0.3]],
          mouthPucker: [[0, 0.3]],
        },
      },
      {
        name: 'misc',
        delay: [100, 5000],
        dt: [[100, 500], [1000, 5000, 2]],
        vs: {
          eyeSquintLeft: [[0, 0.3, 2]],
          eyeSquintRight: [[0, 0.3, 2]],
          browInnerUp: [[0, 0.3, 2]],
          browOuterUpLeft: [[0, 0.3, 2]],
          browOuterUpRight: [[0, 0.3, 2]],
        },
      },
    ],
  },
  angry: {
    baseline: {
      eyesLookDown: 0.1,
      browDownLeft: 0.6,
      browDownRight: 0.6,
      jawForward: 0.3,
      mouthFrownLeft: 0.7,
      mouthFrownRight: 0.7,
      mouthRollLower: 0.2,
      mouthShrugLower: 0.3,
      handFistLeft: 1,
      handFistRight: 1,
    },
    anims: [
      { name: 'breathing', delay: 500, dt: [1000, 500, 1000], vs: { chestInhale: [0.7, 0.7, 0] } },
      {
        name: 'pose',
        alt: [
          { p: 0.4, delay: [5000, 30000], vs: { pose: ['side'] } },
          { p: 0.4, delay: [5000, 30000], vs: { pose: ['straight'] } },
          {
            p: 0.2,
            delay: [5000, 30000],
            vs: { pose: ['hip'] },
            variants: { M: { delay: [5000, 30000], vs: { pose: ['wide'] } } },
          },
        ],
      },
      {
        name: 'head',
        variants: {
          idle: {
            delay: [100, 500],
            dt: [[200, 5000]],
            vs: { bodyRotateX: [[-0.04, 0.1]], bodyRotateY: [[-0.2, 0.2]], bodyRotateZ: [[-0.08, 0.08]] },
          },
          speaking: {
            dt: [[0, 1000, 0]],
            vs: { bodyRotateX: [[-0.05, 0.15, 1, 2]], bodyRotateY: [[-0.1, 0.1]], bodyRotateZ: [[-0.1, 0.1]] },
          },
        },
      },
      {
        name: 'eyes',
        variants: {
          idle: {
            alt: [
              {
                p: 0.2,
                delay: [200, 5000],
                dt: [200, [2000, 5000], [3000, 10000, 1, 2]],
                vs: { headMove: [0.5], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]], eyeContact: [null, 1] },
              },
              {
                delay: [200, 5000],
                dt: [200, [2000, 5000, 1, 2]],
                vs: { headMove: [0.5], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]] },
              },
            ],
          },
          speaking: {
            alt: [
              {
                p: 0.5,
                delay: [200, 5000],
                dt: [0, [3000, 10000, 1, 2], [2000, 5000]],
                vs: {
                  eyeContact: [1, null],
                  headMove: [null, 0.5, null],
                  eyesRotateY: [null, [-0.6, 0.6]],
                  eyesRotateX: [null, [-0.2, 0.6]],
                },
              },
              {
                delay: [200, 5000],
                dt: [200, [2000, 5000, 1, 2]],
                vs: { headMove: [0.5, null], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]] },
              },
            ],
          },
        },
      },
      {
        name: 'blink',
        alt: [
          {
            p: 0.85,
            delay: [1000, 8000, 1, 2],
            dt: [50, [100, 300], 100],
            vs: { eyeBlinkLeft: [1, 1, 0], eyeBlinkRight: [1, 1, 0] },
          },
          {
            delay: [1000, 4000, 1, 2],
            dt: [50, [100, 200], 100, [10, 400, 0], 50, [100, 200], 100],
            vs: { eyeBlinkLeft: [1, 1, 0, 0, 1, 1, 0], eyeBlinkRight: [1, 1, 0, 0, 1, 1, 0] },
          },
        ],
      },
      {
        name: 'mouth',
        delay: [1000, 5000],
        dt: [[100, 500], [100, 5000, 2]],
        vs: {
          mouthRollLower: [[0, 0.3, 2]],
          mouthRollUpper: [[0, 0.3, 2]],
          mouthStretchLeft: [[0, 0.3]],
          mouthStretchRight: [[0, 0.3]],
          mouthPucker: [[0, 0.3]],
        },
      },
      {
        name: 'misc',
        delay: [100, 5000],
        dt: [[100, 500], [1000, 5000, 2]],
        vs: {
          eyeSquintLeft: [[0, 0.3, 2]],
          eyeSquintRight: [[0, 0.3, 2]],
          browInnerUp: [[0, 0.3, 2]],
          browOuterUpLeft: [[0, 0.3, 2]],
          browOuterUpRight: [[0, 0.3, 2]],
        },
      },
    ],
  },
  sad: {
    baseline: {
      eyesLookDown: 0.2,
      browDownRight: 0.1,
      browInnerUp: 0.6,
      browOuterUpRight: 0.2,
      eyeSquintLeft: 0.7,
      eyeSquintRight: 0.7,
      mouthFrownLeft: 0.8,
      mouthFrownRight: 0.8,
      mouthLeft: 0.2,
      mouthPucker: 0.5,
      mouthRollLower: 0.2,
      mouthRollUpper: 0.2,
      mouthShrugLower: 0.2,
      mouthShrugUpper: 0.2,
      mouthStretchLeft: 0.4,
    },
    anims: [
      { name: 'breathing', delay: 1500, dt: [1000, 500, 1000], vs: { chestInhale: [0.3, 0.3, 0] } },
      {
        name: 'pose',
        alt: [
          { p: 0.4, delay: [5000, 30000], vs: { pose: ['side'] } },
          { p: 0.4, delay: [5000, 30000], vs: { pose: ['straight'] } },
          {
            delay: [5000, 20000],
            vs: { pose: ['side'] },
            variants: { full: { delay: [5000, 20000], vs: { pose: ['oneknee'] } } },
          },
        ],
      },
      {
        name: 'head',
        variants: {
          idle: {
            delay: [100, 500],
            dt: [[200, 5000]],
            vs: { bodyRotateX: [[-0.04, 0.1]], bodyRotateY: [[-0.2, 0.2]], bodyRotateZ: [[-0.08, 0.08]] },
          },
          speaking: {
            dt: [[0, 1000, 0]],
            vs: { bodyRotateX: [[-0.05, 0.15, 1, 2]], bodyRotateY: [[-0.1, 0.1]], bodyRotateZ: [[-0.1, 0.1]] },
          },
        },
      },
      {
        name: 'eyes',
        variants: {
          idle: {
            alt: [
              {
                p: 0.2,
                delay: [200, 5000],
                dt: [200, [2000, 5000], [3000, 10000, 1, 2]],
                vs: { headMove: [0.5], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]], eyeContact: [null, 1] },
              },
              {
                delay: [200, 5000],
                dt: [200, [2000, 5000, 1, 2]],
                vs: { headMove: [0.5], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]] },
              },
            ],
          },
          speaking: {
            alt: [
              {
                p: 0.5,
                delay: [200, 5000],
                dt: [0, [3000, 10000, 1, 2], [2000, 5000]],
                vs: {
                  eyeContact: [1, null],
                  headMove: [null, 0.5, null],
                  eyesRotateY: [null, [-0.6, 0.6]],
                  eyesRotateX: [null, [-0.2, 0.6]],
                },
              },
              {
                delay: [200, 5000],
                dt: [200, [2000, 5000, 1, 2]],
                vs: { headMove: [0.5, null], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]] },
              },
            ],
          },
        },
      },
      {
        name: 'blink',
        alt: [
          {
            p: 0.85,
            delay: [1000, 8000, 1, 2],
            dt: [50, [100, 300], 100],
            vs: { eyeBlinkLeft: [1, 1, 0], eyeBlinkRight: [1, 1, 0] },
          },
          {
            delay: [1000, 4000, 1, 2],
            dt: [50, [100, 200], 100, [10, 400, 0], 50, [100, 200], 100],
            vs: { eyeBlinkLeft: [1, 1, 0, 0, 1, 1, 0], eyeBlinkRight: [1, 1, 0, 0, 1, 1, 0] },
          },
        ],
      },
      {
        name: 'mouth',
        delay: [1000, 5000],
        dt: [[100, 500], [100, 5000, 2]],
        vs: {
          mouthRollLower: [[0, 0.3, 2]],
          mouthRollUpper: [[0, 0.3, 2]],
          mouthStretchLeft: [[0, 0.3]],
          mouthStretchRight: [[0, 0.3]],
          mouthPucker: [[0, 0.3]],
        },
      },
      {
        name: 'misc',
        delay: [100, 5000],
        dt: [[100, 500], [1000, 5000, 2]],
        vs: {
          eyeSquintLeft: [[0, 0.3, 2]],
          eyeSquintRight: [[0, 0.3, 2]],
          browInnerUp: [[0, 0.3, 2]],
          browOuterUpLeft: [[0, 0.3, 2]],
          browOuterUpRight: [[0, 0.3, 2]],
        },
      },
    ],
  },
  fear: {
    baseline: {
      browInnerUp: 0.7,
      eyeSquintLeft: 0.5,
      eyeSquintRight: 0.5,
      eyeWideLeft: 0.6,
      eyeWideRight: 0.6,
      mouthClose: 0.1,
      mouthFunnel: 0.3,
      mouthShrugLower: 0.5,
      mouthShrugUpper: 0.5,
    },
    anims: [
      { name: 'breathing', delay: 500, dt: [1000, 500, 1000], vs: { chestInhale: [0.7, 0.7, 0] } },
      {
        name: 'pose',
        alt: [
          { p: 0.8, delay: [5000, 30000], vs: { pose: ['side'] } },
          { delay: [5000, 30000], vs: { pose: ['straight'] } },
          { delay: [5000, 20000], vs: { pose: ['wide'] } },
          {
            delay: [5000, 20000],
            vs: { pose: ['side'] },
            variants: { full: { delay: [5000, 20000], vs: { pose: ['oneknee'] } } },
          },
        ],
      },
      {
        name: 'head',
        variants: {
          idle: {
            delay: [100, 500],
            dt: [[200, 3000]],
            vs: { bodyRotateX: [[-0.06, 0.12]], bodyRotateY: [[-0.7, 0.7]], bodyRotateZ: [[-0.1, 0.1]] },
          },
          speaking: {
            dt: [[0, 1000, 0]],
            vs: { bodyRotateX: [[-0.05, 0.15, 1, 2]], bodyRotateY: [[-0.1, 0.1]], bodyRotateZ: [[-0.1, 0.1]] },
          },
        },
      },
      {
        name: 'eyes',
        variants: {
          idle: {
            alt: [
              {
                p: 0.2,
                delay: [200, 5000],
                dt: [200, [2000, 5000], [3000, 10000, 1, 2]],
                vs: { headMove: [0.5], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]], eyeContact: [null, 1] },
              },
              {
                delay: [200, 5000],
                dt: [200, [2000, 5000, 1, 2]],
                vs: { headMove: [0.5], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]] },
              },
            ],
          },
          speaking: {
            alt: [
              {
                p: 0.5,
                delay: [200, 5000],
                dt: [0, [3000, 10000, 1, 2], [2000, 5000]],
                vs: {
                  eyeContact: [1, null],
                  headMove: [null, 0.5, null],
                  eyesRotateY: [null, [-0.6, 0.6]],
                  eyesRotateX: [null, [-0.2, 0.6]],
                },
              },
              {
                delay: [200, 5000],
                dt: [200, [2000, 5000, 1, 2]],
                vs: { headMove: [0.5, null], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]] },
              },
            ],
          },
        },
      },
      {
        name: 'blink',
        alt: [
          {
            p: 0.85,
            delay: [1000, 8000, 1, 2],
            dt: [50, [100, 300], 100],
            vs: { eyeBlinkLeft: [1, 1, 0], eyeBlinkRight: [1, 1, 0] },
          },
          {
            delay: [1000, 4000, 1, 2],
            dt: [50, [100, 200], 100, [10, 400, 0], 50, [100, 200], 100],
            vs: { eyeBlinkLeft: [1, 1, 0, 0, 1, 1, 0], eyeBlinkRight: [1, 1, 0, 0, 1, 1, 0] },
          },
        ],
      },
      {
        name: 'mouth',
        delay: [1000, 5000],
        dt: [[100, 500], [100, 5000, 2]],
        vs: {
          mouthRollLower: [[0, 0.3, 2]],
          mouthRollUpper: [[0, 0.3, 2]],
          mouthStretchLeft: [[0, 0.3]],
          mouthStretchRight: [[0, 0.3]],
          mouthPucker: [[0, 0.3]],
        },
      },
      {
        name: 'misc',
        delay: [100, 5000],
        dt: [[100, 500], [1000, 5000, 2]],
        vs: {
          eyeSquintLeft: [[0, 0.3, 2]],
          eyeSquintRight: [[0, 0.3, 2]],
          browInnerUp: [[0, 0.3, 2]],
          browOuterUpLeft: [[0, 0.3, 2]],
          browOuterUpRight: [[0, 0.3, 2]],
        },
      },
    ],
  },
  disgust: {
    baseline: {
      browDownLeft: 0.7,
      browDownRight: 0.1,
      browInnerUp: 0.3,
      eyeSquintLeft: 1,
      eyeSquintRight: 1,
      eyeWideLeft: 0.5,
      eyeWideRight: 0.5,
      eyesRotateX: 0.05,
      mouthLeft: 0.4,
      mouthPressLeft: 0.3,
      mouthRollLower: 0.3,
      mouthShrugLower: 0.3,
      mouthShrugUpper: 0.8,
      mouthUpperUpLeft: 0.3,
      noseSneerLeft: 1,
      noseSneerRight: 0.7,
    },
    anims: [
      { name: 'breathing', delay: 1500, dt: [1000, 500, 1000], vs: { chestInhale: [0.5, 0.5, 0] } },
      { name: 'pose', alt: [{ delay: [5000, 20000], vs: { pose: ['side'] } }] },
      {
        name: 'head',
        variants: {
          idle: {
            delay: [100, 500],
            dt: [[200, 5000]],
            vs: { bodyRotateX: [[-0.04, 0.1]], bodyRotateY: [[-0.2, 0.2]], bodyRotateZ: [[-0.08, 0.08]] },
          },
          speaking: {
            dt: [[0, 1000, 0]],
            vs: { bodyRotateX: [[-0.05, 0.15, 1, 2]], bodyRotateY: [[-0.1, 0.1]], bodyRotateZ: [[-0.1, 0.1]] },
          },
        },
      },
      {
        name: 'eyes',
        variants: {
          idle: {
            alt: [
              {
                p: 0.2,
                delay: [200, 5000],
                dt: [200, [2000, 5000], [3000, 10000, 1, 2]],
                vs: { headMove: [0.5], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]], eyeContact: [null, 1] },
              },
              {
                delay: [200, 5000],
                dt: [200, [2000, 5000, 1, 2]],
                vs: { headMove: [0.5], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]] },
              },
            ],
          },
          speaking: {
            alt: [
              {
                p: 0.5,
                delay: [200, 5000],
                dt: [0, [3000, 10000, 1, 2], [2000, 5000]],
                vs: {
                  eyeContact: [1, null],
                  headMove: [null, 0.5, null],
                  eyesRotateY: [null, [-0.6, 0.6]],
                  eyesRotateX: [null, [-0.2, 0.6]],
                },
              },
              {
                delay: [200, 5000],
                dt: [200, [2000, 5000, 1, 2]],
                vs: { headMove: [0.5, null], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]] },
              },
            ],
          },
        },
      },
      {
        name: 'blink',
        alt: [
          {
            p: 0.85,
            delay: [1000, 8000, 1, 2],
            dt: [50, [100, 300], 100],
            vs: { eyeBlinkLeft: [1, 1, 0], eyeBlinkRight: [1, 1, 0] },
          },
          {
            delay: [1000, 4000, 1, 2],
            dt: [50, [100, 200], 100, [10, 400, 0], 50, [100, 200], 100],
            vs: { eyeBlinkLeft: [1, 1, 0, 0, 1, 1, 0], eyeBlinkRight: [1, 1, 0, 0, 1, 1, 0] },
          },
        ],
      },
      {
        name: 'mouth',
        delay: [1000, 5000],
        dt: [[100, 500], [100, 5000, 2]],
        vs: {
          mouthRollLower: [[0, 0.3, 2]],
          mouthRollUpper: [[0, 0.3, 2]],
          mouthStretchLeft: [[0, 0.3]],
          mouthStretchRight: [[0, 0.3]],
          mouthPucker: [[0, 0.3]],
        },
      },
      {
        name: 'misc',
        delay: [100, 5000],
        dt: [[100, 500], [1000, 5000, 2]],
        vs: {
          eyeSquintLeft: [[0, 0.3, 2]],
          eyeSquintRight: [[0, 0.3, 2]],
          browInnerUp: [[0, 0.3, 2]],
          browOuterUpLeft: [[0, 0.3, 2]],
          browOuterUpRight: [[0, 0.3, 2]],
        },
      },
    ],
  },
  love: {
    baseline: {
      browInnerUp: 0.4,
      browOuterUpLeft: 0.2,
      browOuterUpRight: 0.2,
      mouthSmile: 0.2,
      eyeBlinkLeft: 0.6,
      eyeBlinkRight: 0.6,
      eyeWideLeft: 0.7,
      eyeWideRight: 0.7,
      bodyRotateX: 0.1,
      mouthDimpleLeft: 0.1,
      mouthDimpleRight: 0.1,
      mouthPressLeft: 0.2,
      mouthShrugUpper: 0.2,
      mouthUpperUpLeft: 0.1,
      mouthUpperUpRight: 0.1,
    },
    anims: [
      { name: 'breathing', delay: 1500, dt: [1500, 500, 1500], vs: { chestInhale: [0.8, 0.8, 0] } },
      {
        name: 'pose',
        alt: [
          { p: 0.4, delay: [5000, 30000], vs: { pose: ['side'] } },
          { p: 0.2, delay: [5000, 30000], vs: { pose: ['straight'] } },
          {
            p: 0.2,
            delay: [5000, 30000],
            vs: { pose: ['hip'] },
            variants: { M: { delay: [5000, 30000], vs: { pose: ['side'] } } },
          },
          {
            delay: [5000, 10000],
            vs: { pose: ['side'] },
            variants: { full: { delay: [5000, 10000], vs: { pose: ['kneel'] } } },
          },
          {
            delay: [1000, 3000],
            vs: { pose: ['turn'] },
            variants: { M: { delay: [1000, 3000], vs: { pose: ['wide'] } } },
          },
          {
            delay: [1000, 3000],
            vs: { pose: ['back'] },
            variants: { M: { delay: [1000, 3000], vs: { pose: ['wide'] } } },
          },
          {
            delay: [5000, 20000],
            vs: { pose: ['side'] },
            variants: {
              M: { delay: [5000, 20000], vs: { pose: ['side'] } },
              full: { delay: [5000, 20000], vs: { pose: ['bend'] } },
            },
          },
          {
            delay: [1000, 3000],
            vs: { pose: ['side'] },
            variants: { full: { delay: [5000, 10000], vs: { pose: ['oneknee'] } } },
          },
        ],
      },
      {
        name: 'head',
        variants: {
          idle: {
            dt: [[1000, 5000]],
            vs: { bodyRotateX: [[-0.04, 0.1]], bodyRotateY: [[-0.3, 0.3]], bodyRotateZ: [[-0.08, 0.08]] },
          },
          speaking: {
            dt: [[0, 1000, 0]],
            vs: { bodyRotateX: [[-0.05, 0.15, 1, 2]], bodyRotateY: [[-0.1, 0.1]], bodyRotateZ: [[-0.1, 0.1]] },
          },
        },
      },
      {
        name: 'eyes',
        variants: {
          idle: {
            alt: [
              {
                p: 0.2,
                delay: [200, 5000],
                dt: [200, [2000, 5000], [3000, 10000, 1, 2]],
                vs: { headMove: [0.5], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]], eyeContact: [null, 1] },
              },
              {
                delay: [200, 5000],
                dt: [200, [2000, 5000, 1, 2]],
                vs: { headMove: [0.5], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]] },
              },
            ],
          },
          speaking: {
            alt: [
              {
                p: 0.5,
                delay: [200, 5000],
                dt: [0, [3000, 10000, 1, 2], [2000, 5000]],
                vs: {
                  eyeContact: [1, null],
                  headMove: [null, 0.5, null],
                  eyesRotateY: [null, [-0.6, 0.6]],
                  eyesRotateX: [null, [-0.2, 0.6]],
                },
              },
              {
                delay: [200, 5000],
                dt: [200, [2000, 5000, 1, 2]],
                vs: { headMove: [0.5, null], eyesRotateY: [[-0.6, 0.6]], eyesRotateX: [[-0.2, 0.6]] },
              },
            ],
          },
        },
      },
      {
        name: 'blink',
        alt: [
          {
            p: 0.85,
            delay: [2000, 8000, 1, 2],
            dt: [50, [100, 300], 100],
            vs: { eyeBlinkLeft: [1, 1, 0], eyeBlinkRight: [1, 1, 0] },
          },
          {
            delay: [2000, 4000, 1, 2],
            dt: [50, [100, 200], 100, [10, 400, 0], 50, [100, 200], 100],
            vs: { eyeBlinkLeft: [1, 1, 0, 0, 1, 1, 0], eyeBlinkRight: [1, 1, 0, 0, 1, 1, 0] },
          },
        ],
      },
      {
        name: 'mouth',
        delay: [1000, 5000],
        dt: [[100, 500], [100, 5000, 2]],
        vs: {
          mouthLeft: [[0, 0.3, 2]],
          mouthRollLower: [[0, 0.3, 2]],
          mouthRollUpper: [[0, 0.3, 2]],
          mouthStretchLeft: [[0, 0.3]],
          mouthStretchRight: [[0, 0.3]],
          mouthPucker: [[0, 0.3]],
        },
      },
      {
        name: 'misc',
        delay: [100, 5000],
        dt: [[500, 1000], [1000, 5000, 2]],
        vs: {
          eyeSquintLeft: [[0, 0.3, 2]],
          eyeSquintRight: [[0, 0.3, 2]],
          browInnerUp: [[0.3, 0.6, 2]],
          browOuterUpLeft: [[0.1, 0.3, 2]],
          browOuterUpRight: [[0.1, 0.3, 2]],
        },
      },
    ],
  },
  sleep: {
    baseline: { eyeBlinkLeft: 1, eyeBlinkRight: 1, eyesClosed: 0.6 },
    anims: [
      { name: 'breathing', delay: 1500, dt: [1000, 500, 1000], vs: { chestInhale: [0.6, 0.6, 0] } },
      { name: 'pose', alt: [{ delay: [5000, 20000], vs: { pose: ['side'] } }] },
      {
        name: 'head',
        delay: [1000, 5000],
        dt: [[2000, 10000]],
        vs: { bodyRotateX: [[0, 0.4]], bodyRotateY: [[-0.1, 0.1]], bodyRotateZ: [[-0.04, 0.04]] },
      },
      { name: 'eyes', delay: 10010, dt: [], vs: {  } },
      { name: 'blink', delay: 10020, dt: [], vs: {  } },
      { name: 'mouth', delay: 10030, dt: [], vs: {  } },
      { name: 'misc', delay: 10040, dt: [], vs: {  } },
    ],
  },
}
