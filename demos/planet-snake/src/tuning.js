export const TUNING = {
  radius: 8, // Planet radius in surface units.
  dt: 1 / 60, // Seconds per tick.
  speedBase: 4.2, // Starting speed in units per second.
  speedPerFriend: 0.15, // Extra speed for each friend.
  speedMax: 5.4, // Top speed in units per second.
  turnRate: 3.2, // Full steering in radians per second.
  spacing: 1.05, // Gap along the trail. Keep spacing <= 2 * hit.
  headRadius: 0.42, // Size of the fox.
  followerRadius: 0.40, // Size of a friend in the tail.
  friendRadius: 0.38, // Size of a waiting friend.
  pickup: 0.80, // Center distance for collecting a friend.
  hit: 0.70, // Center distance for a crash. Keep short tails clear at full turn.
  spawnFromHead: 2.8, // Minimum gap from the fox.
  spawnBandMax: 7, // Maximum gap for nearby spawn attempts.
  spawnFromTail: 1.05, // Minimum gap from each follower.
  spawnBandTries: 200, // Attempts to place a friend nearby.
  spawnGlobalTries: 400, // Extra attempts anywhere on the planet.
  firstFriendDistance: 4.6, // Distance to the first friend.
  firstFriendDegrees: 22, // Angle to the right of the starting heading.
  seedTrailSpacings: 2, // Trail gaps laid down before the first move.
  bearingDeadZone: 1e-6, // Keep the last bearing when the tangent is this small.
};
