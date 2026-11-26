import { notFound } from 'next/navigation';

import { Blackjack } from '@/components/games/Blackjack';
import { Coinflip } from '@/components/games/Coinflip';
import { Avia } from '@/components/games/Avia';
import { Crash } from '@/components/games/Crash';
import { Dice } from '@/components/games/Dice';
import { HiLo } from '@/components/games/HiLo';
import { Mines } from '@/components/games/Mines';
import { Plinko } from '@/components/games/Plinko';
import { Poker } from '@/components/games/Poker';
import { Slots } from '@/components/games/Slots';
import { Wheel } from '@/components/games/Wheel';
import { Keno } from '@/components/games/Keno';
import { Baccarat } from '@/components/games/Baccarat';
import { Scratch } from '@/components/games/Scratch';
import { Tower } from '@/components/games/Tower';
import { VideoPoker } from '@/components/games/VideoPoker';

const GAMES = {
  crash: <Crash />,
  avia: <Avia />,
  slots: <Slots />,
  blackjack: <Blackjack />,
  poker: <Poker />,
  coinflip: <Coinflip />,
  mines: <Mines />,
  dice: <Dice />,
  plinko: <Plinko />,
  hilo: <HiLo />,
  wheel: <Wheel />,
  scratch: <Scratch />,
  tower: <Tower />,
  keno: <Keno />,
  vpoker: <VideoPoker />,
  baccarat: <Baccarat />,
};

export default async function PlayPage({ params }: PageProps<'/play/[game]'>) {
  const { game } = await params;
  if (!(game in GAMES)) notFound();
  return GAMES[game as keyof typeof GAMES];
}
