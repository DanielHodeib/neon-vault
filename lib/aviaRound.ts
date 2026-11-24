// Avia Masters round lifecycle. One place decides which step may follow which; anything else is ignored,
// so a double click or a late timer can never start a second round or end a round twice.
export type RoundState = 'IDLE' | 'BETTING' | 'TAKEOFF' | 'IN_FLIGHT' | 'LANDING' | 'FINISHED' | 'RESET';
export type RoundEvent =
  | { type: 'REQUEST' } // the player pressed Start; the server has not answered yet
  | { type: 'FLIGHT_STARTED' } // the server accepted the bet and sent the flight
  | { type: 'FAILED' } // the server refused (balance, limit, maintenance …)
  | { type: 'PHASE'; phase: 'TAKEOFF' | 'IN_FLIGHT' | 'LANDING' }
  | { type: 'DONE' } // the plane has landed or sunk; result and payout are final
  | { type: 'NEXT' } // leave the result screen
  | { type: 'RESET_DONE' }; // scene cleared

const ORDER: RoundState[] = ['TAKEOFF', 'IN_FLIGHT', 'LANDING'];

export function transition(state: RoundState, event: RoundEvent): RoundState {
  switch (event.type) {
    case 'REQUEST':
      return state === 'IDLE' || state === 'BETTING' ? 'BETTING' : state;
    case 'FLIGHT_STARTED':
      return state === 'BETTING' ? 'TAKEOFF' : state;
    case 'FAILED':
      return state === 'BETTING' ? 'IDLE' : state;
    case 'PHASE':
      // forward only: an old frame can not pull the plane back to take-off
      return ORDER.includes(state) && ORDER.indexOf(event.phase) > ORDER.indexOf(state) ? event.phase : state;
    case 'DONE':
      return ORDER.includes(state) ? 'FINISHED' : state;
    case 'NEXT':
      return state === 'FINISHED' ? 'RESET' : state;
    case 'RESET_DONE':
      return state === 'RESET' ? 'IDLE' : state;
  }
}

/** A round is running (or about to): bet, speed and autoplay are locked. */
export const isActive = (s: RoundState) => s === 'BETTING' || ORDER.includes(s);
/** The player may press Start now (from the idle screen or from a finished round). */
export const canStart = (s: RoundState) => s === 'IDLE' || s === 'FINISHED';
