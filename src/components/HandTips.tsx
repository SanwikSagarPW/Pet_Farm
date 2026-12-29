import { useEffect, useState } from 'react';
import { quality } from '../quality';

/** Rotating tips that teach the hand tricks, one at a time. */
export function HandTips({ pet }: { pet: string }) {
  const tips = [
    ['✋', `Hold your hand flat and still – ${pet} hops on!`],
    ['👋', `Wave hello to ${pet}`],
    ['👍', 'Thumbs up for a twirl'],
    ['✌️', `Peace sign: ${pet} sits up and begs`],
    ['👉', 'Point – the butterfly comes to your finger'],
    // Phones follow one hand (the other is holding the phone), so no clapping there.
    ...(quality.vision.hands === 2 ? [['👏', 'Clap for a party']] : []),
    ['✊', 'Make a fist for nap time'],
  ];
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setI((n) => n + 1), 4500);
    return () => clearInterval(id);
  }, []);
  const [icon, text] = tips[i % tips.length];
  return (
    <div key={i} className="pop-in pointer-events-none mx-auto mt-2 flex max-w-[92%] short:hidden land:ml-3 land:flex land:max-w-[calc(100%-20rem)] items-center panel gap-2 rounded-full py-1 pr-4 pl-2">
      <span className="grid size-8 place-items-center rounded-full bg-gold-light text-lg" aria-hidden>
        {icon}
      </span>
      <p className="text-sm font-bold short:text-xs">{text}</p>
    </div>
  );
}
