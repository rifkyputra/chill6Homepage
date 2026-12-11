import journal from './journal.js';
import pose from './pose.js';
import ride from './ride.js';
import sit from './sit.js';
import dance from './dance.js';

/** Browser behaviour for each action id in shared/lounge-rules.json. A new action adds a file here and a registry entry. */
export const plugins = {journal,pose,dance,ride,sit};
