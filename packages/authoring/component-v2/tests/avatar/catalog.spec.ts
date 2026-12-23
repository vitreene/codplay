import { describe, expect, it } from 'vitest'
import { AVATAR_MOODS } from '../../src/avatar/data/avatar-moods'
import { TH_GESTURES } from '../../src/avatar/data/th-gestures'
import { TH_MOODS } from '../../src/avatar/data/th-moods'
import { TH_POSES } from '../../src/avatar/data/th-poses'
import { baselineValue, morphBaseline } from '../../src/avatar/data/th-morphs'
import {
  AVATAR_GESTURE_MOTION_NAMES,
  AVATAR_MOOD_MOTION_NAMES,
  getAvatarMoodBaseline,
  getAvatarMotion,
} from '../../src/avatar/gesture/motion-catalog'
import { sampleOverlay } from '../../src/avatar/gesture/overlay'
import { POSE_PROP_KEYS } from '../../src/avatar/rig/pose-props'

describe('motion catalogue', () => {
  it('classes an action by the hand gesture marker it carries', () => {
    expect(getAvatarMotion('nod_yes')?.motionClass).toBe('expression')
    expect(getAvatarMotion('bow')?.motionClass).toBe('expression')
    expect(getAvatarMotion('wave_right')?.motionClass).toBe('gesture')
    expect(getAvatarMotion('dance')?.motionClass).toBe('gesture')
    expect(AVATAR_GESTURE_MOTION_NAMES).toHaveLength(78)
  })

  it('does not return a mood as an action, nor an action as a mood', () => {
    expect(getAvatarMotion('thinking')).toBeUndefined()
    expect(getAvatarMoodBaseline('nod_yes')).toBeUndefined()
    expect(getAvatarMotion('constructor')).toBeUndefined()
  })

  it('eases head and body rotations with a smoothstep for expressions only', () => {
    expect(getAvatarMotion('nod_yes')?.template.smoothRotations).toBe(true)
    expect(getAvatarMotion('wave_right')?.template.smoothRotations).toBeUndefined()
  })

  it('completes hand gesture frames like MotionEngine: hold, authored side, 800 ms transition', () => {
    expect(getAvatarMotion('dance')?.template.vs?.gesture).toEqual([['handup', Infinity, true, 800], null])
  })

  it('reads the baseline of a catalogue mood and splits the eye rotation', () => {
    expect(AVATAR_MOOD_MOTION_NAMES).toHaveLength(19)
    expect(AVATAR_MOOD_MOTION_NAMES).not.toContain('surprise')
    const smirk = getAvatarMoodBaseline('smirk')!
    expect(smirk.eyeLookOutLeft).toBe(0.7)
    expect(smirk.eyeLookInLeft).toBe(0)
    expect(smirk.eyesRotateY).toBeUndefined()
    expect(smirk.eyeContact).toBeUndefined()
  })
})

describe('overlay', () => {
  const overlay = { bones: { Head: { freq: 10, amp: [0.1, 0, 0] } }, delay: 0, duration: 2000 }

  it('oscillates inside a fade in and a fade out', () => {
    expect(sampleOverlay(overlay, 1000)?.Head?.rotation?.x).toBeCloseTo(-0.0544, 4)
    expect(sampleOverlay(overlay, 0)?.Head?.rotation?.x).toBe(0)
    expect(Math.abs(sampleOverlay(overlay, 2000)?.Head?.rotation?.x ?? 1)).toBeLessThan(1e-12)
  })

  it('moves only bones the rig writes a pose for', () => {
    const written = new Set(POSE_PROP_KEYS)
    let bones = 0
    for (const name of [...AVATAR_GESTURE_MOTION_NAMES, ...AVATAR_MOOD_MOTION_NAMES]) {
      const overlay = getAvatarMotion(name)?.overlay
      if (overlay === undefined) continue
      for (const fraction of [0.1, 0.25, 0.5, 0.75, 0.9]) {
        const frame = sampleOverlay(overlay, overlay.delay + overlay.duration * fraction) ?? {}
        for (const [bone, offset] of Object.entries(frame)) {
          bones += 1
          if (offset.rotation !== undefined) expect(written, `${name}: ${bone}.quaternion`).toContain(`${bone}.quaternion`)
          if (offset.position !== undefined) expect(written, `${name}: ${bone}.position`).toContain(`${bone}.position`)
        }
      }
    }
    expect(bones).toBeGreaterThan(0)
  })

  it('is absent before its delay and after its end', () => {
    const late = { ...overlay, delay: 500 }
    expect(sampleOverlay(late, 499)).toBeNull()
    expect(sampleOverlay(late, 2501)).toBeNull()
    expect(sampleOverlay(late, 1500)).not.toBeNull()
  })

  it('runs on its own clock: the dance overlay outlasts its source', () => {
    const dance = getAvatarMotion('dance')!
    expect(dance.durationMs).toBe(2600)
    const frame = sampleOverlay(dance.overlay!, 2800)
    expect(frame).not.toBeNull()
    expect(Math.abs(frame!.Hips!.rotation!.y)).toBeGreaterThan(0)
  })
})

describe('data tables', () => {
  it('lists the ten TalkingHead poses with their posture flags', () => {
    expect(Object.keys(TH_POSES)).toEqual(['side', 'hip', 'turn', 'bend', 'back', 'straight', 'wide', 'oneknee', 'kneel', 'sitting'])
    expect(TH_POSES.straight?.standing).toBe(true)
    expect(TH_POSES.bend?.bend).toBe(true)
    expect(TH_POSES.kneel).toMatchObject({ kneeling: true, lying: true })
    expect(TH_POSES.sitting).toMatchObject({ sitting: true, lying: true })
    expect(Object.keys(TH_POSES.side!.props)).toContain('Hips.position')
  })

  it('keeps the shrug ranges of TalkingHead', () => {
    expect(TH_GESTURES.shrug?.['Neck.rotation']?.x).toEqual([-0.3, 0.3, 1, 2])
  })

  it('gives the moods missing from TalkingHead the catalogue baseline and the neutral animations', () => {
    expect(Object.keys(AVATAR_MOODS)).toEqual(expect.arrayContaining(['happy', 'thinking']))
    expect(AVATAR_MOODS.happy).toBe(TH_MOODS.happy)
    expect(AVATAR_MOODS.thinking?.anims).toBe(TH_MOODS.neutral?.anims)
    expect(AVATAR_MOODS.thinking?.baseline).toEqual(getAvatarMoodBaseline('thinking'))
  })

  it('resolves a baseline as TalkingHead setMood: the mood, else 0, else none', () => {
    expect(morphBaseline('mouthSmile', { mouthSmile: 0.2 })).toBe(0.2)
    expect(morphBaseline('mouthSmile', {})).toBe(0)
    expect(morphBaseline('bodyRotateY', {})).toBeNull()
    expect(morphBaseline('eyeLookInLeft', {})).toBeNull()
  })

  it('reads the baseline of the eye rotations as the difference of their split morphs', () => {
    const table: Record<string, number> = { eyeLookOutLeft: 0.5, eyeLookInLeft: 0.2, eyesLookDown: 0.1 }
    expect(baselineValue('eyesRotateY', (m) => table[m] ?? null)).toBeCloseTo(0.3, 10)
    expect(baselineValue('eyesRotateX', (m) => table[m] ?? null)).toBeCloseTo(0.1, 10)
    expect(baselineValue('mouthSmile', (m) => table[m])).toBeUndefined()
  })
})
