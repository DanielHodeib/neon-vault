import { notFound } from 'next/navigation';

import { Blackjack } from '@/components/games/Blackjack';
import { Coinflip } from '@/components/games/Coinflip';
import { Avia } from '@/components/games/Avia';
import { Crash } from '@/components/games/Crash';
import { HiLo } from '@/components/games/HiLo';
import { Mines } from '@/components/games/Mines';
import { Roulette } from '@/components/games/Roulette';
import { Plinko } from '@/components/games/Plinko';
import { Poker } from '@/components/games/Poker';
import { Slots } from '@/components/games/Slots';
import { Wheel } from '@/components/games/Wheel';
import { Keno } from '@/components/games/Keno';
import { Scratch } from '@/components/games/Scratch';

const GAMES = {
  crash: <Crash />,
  roulette: <Roulette />,
  avia: <Avia />,
  slots: <Slots />,
  blackjack: <Blackjack />,
  poker: <Poker />,
  coinflip: <Coinflip />,
  mines: <Mines />,
  plinko: <Plinko />,
  hilo: <HiLo />,
  wheel: <Wheel />,
  scratch: <Scratch />,
  keno: <Keno />,
};

export default async function PlayPage({ params }: PageProps<'/play/[game]'>) {
  const { game } = await params;
  if (!(game in GAMES)) notFound();
  return GAMES[game as keyof typeof GAMES];
}
