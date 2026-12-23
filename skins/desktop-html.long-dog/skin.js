// The Long Dog. ink.js prints, dog.js draws the animal, things.js draws what it carries, stage.js keeps time.
// back.js is the monitor with the dog on it, front.js the one with its head. Nothing is drawn while nothing moves.
(async function () {
  'use strict';
  const role = await Desk.role(), pair = await Stage.pair(role); Stage.sound = await Desk.store.get('sound', false) === true;
  await (role === 'second' ? Front : Back).start(pair);
})();
