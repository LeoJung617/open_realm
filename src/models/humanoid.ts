// Humanoid rigs: the public entry. People and humanoid creatures are procedural skinned meshes
// (a few draw calls each), posed every frame by code and drawn for the game's pixel-art picture.
//
//   humanoid-kit.ts      types, colour/geometry helpers, bones, part assembly
//   humanoid-body.ts     the resolved look, proportions, torso, head and face, hair, arms, legs
//   humanoid-outfit.ts   garments and armour, headwear, cloaks, belts, packs
//   humanoid-undead.ts   skeletons, crypt guardian, ghoul, wraith, cultist
//   humanoid-gear.ts     weapons, tools and shields
//   humanoid-anim.ts     poses, walk/run cycle, actions, cloth and grip follow-through
//   humanoid-rig.ts      assembly: build, rebuild on equipment change, weapon and shield handling
import { mix, shade, type CreatureOptions, type HumanoidOptions, type HumanoidRig } from './humanoid-kit';
import { makeRig } from './humanoid-rig';
import { buildCultist, buildGhoul, buildSkeleton, buildWraith } from './humanoid-undead';

export type { CreatureOptions, HumanAction, HumanAnim, HumanoidOptions, HumanoidRig, Outfit, WeaponKind } from './humanoid-kit';

/**
 * A person or a human-shaped enemy; everything about the look is decided by the options.
 * With `skeleton: true` the figure is a skeleton warrior; `variant` picks soldier (default),
 * archer (also chosen whenever a bow is held) or champion.
 */
export function createHumanoid(opts: HumanoidOptions = {}): HumanoidRig {
  if (opts.skeleton) {
    // a champion wears the rag of a cloak unless told otherwise
    const o = opts.variant === 'champion' && opts.cape === undefined ? { cape: 0x3a1c1e, ...opts } : opts;
    return makeRig(o, { creature: 'skeleton', body: buildSkeleton });
  }
  return makeRig(opts);
}

/** is this glow colour a warm one (flame) and not a cold one (ghost light)? */
const warm = (hex: number): boolean => ((hex >> 16) & 255) > (hex & 255) * 1.3;

/** Ghoul: a hunched corpse-eater on long arms. Fights with its claws: leave the weapon at 'none'. */
export function createGhoul(o: CreatureOptions = {}): HumanoidRig {
  const rig = makeRig(
    { skin: o.tint ?? 0x97a08a, tunic: 0x4a3a30, glowEyes: o.glow ?? 0xc8f25a, hairStyle: 'bald', scale: o.scale ?? 1, seed: o.seed },
    { creature: 'ghoul', body: buildGhoul, height: 1.5 },
  );
  rig.setWeapon('none');
  return rig;
}

/**
 * Wraith: a floating, legless shroud with two lights in its hood. Bare bone hands by default; a scythe suits it too.
 * With a warm glow (or `lamp: true`) it is the lamp keeper: a lit lamp hangs from its left hand.
 */
export function createWraith(o: CreatureOptions = {}): HumanoidRig {
  const tint = o.tint ?? 0x4b5568, glow = o.glow ?? 0x9d86ff;
  const rig = makeRig(
    { robe: true, tunic: tint, cape: shade(tint, 0.7), cloak: 'tattered', glowEyes: glow, lamp: o.lamp ?? warm(glow), scale: o.scale ?? 1, seed: o.seed },
    { creature: 'wraith', body: buildWraith, height: 2.05 },
  );
  rig.setWeapon('none');
  return rig;
}

/** Cultist: robed worshipper in a tall hood and a bone mask. Comes with a staff; a dagger or a mace also fit. */
export function createCultist(o: CreatureOptions = {}): HumanoidRig {
  const rig = makeRig(
    {
      robe: true, helmet: 'hood', hairStyle: 'hood', mask: 'bone', outfit: 'monk', tunic: o.tint ?? 0x642828, pants: 0x241c1c, boots: 0x1e1612,
      belt: 0x2a1c14, skin: 0xb9a08a, trim: 0xc46a2c, glowEyes: o.glow ?? null, scale: o.scale ?? 1, seed: o.seed,
    },
    { body: buildCultist, height: 1.98, heavy: 'slam' },
  );
  rig.setWeapon('staff', 0x2a2024);
  return rig;
}

/**
 * Crypt guardian: a giant skeleton in old plate with a light burning in its breast. Comes with a great axe.
 * The plate takes its colour from the tint; a cold glow turns the gold of its edges to pale silver (the tomb warden).
 */
export function createCryptGuardian(o: CreatureOptions = {}): HumanoidRig {
  const tint = o.tint ?? 0x3c4a48, glow = o.glow ?? 0xff8a3a;
  const metal = o.metal ?? shade(mix(tint, 0x7c8478, 0.45), 1.25);
  const trim = o.trim ?? (warm(glow) ? 0xb08a3a : 0xb9c2cc);
  const rig = makeRig(
    { skeleton: true, glowEyes: glow, tunic: tint, cape: shade(tint, 0.8), metal, trim, bulk: 1.25, scale: o.scale ?? 1.5, seed: o.seed },
    { creature: 'skeleton', variant: 'guardian', body: buildSkeleton, height: 2.12, shield: 'kite', heavy: 'slam' },
  );
  rig.setWeapon('greataxe');
  return rig;
}
