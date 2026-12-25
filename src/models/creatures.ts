// Creatures: one place to import every beast from. Each family lives in its own module on the
// shared toolkit (creatures-kit.ts): soft-skinned procedural meshes, IK-planted feet, and one
// animation contract (BeastRig.update(dt, { speed, action, actionT })).
export type { BeastAction, BeastAnim, BeastRig } from './creatures-kit';
export { createWolf } from './creatures-wolf';
export { createDeer, createBoar } from './creatures-wild';
export { createTroll } from './creatures-troll';
export { createHound } from './creatures-hound';
export { createSpider } from './creatures-spider';
export { createLurker } from './creatures-lurker';
export { createBat } from './creatures-bat';
export { createCrow } from './creatures-crow';
