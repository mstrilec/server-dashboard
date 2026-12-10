import { useState } from 'react';
import { useSystemInfo } from '../../lib/system';
import { safeTimeZone } from '../../lib/time';
import { ActivityGrid } from './ActivityGrid';
import { ChatLog } from './ChatLog';
import { EventFeed } from './EventFeed';
import { PlayerCard } from './PlayerCard';
import { PlayerHours } from './PlayerHours';
import { TpsChart } from './TpsChart';

/**
 * From 1024 px a 12-column grid: activity, TPS and the event feed on the left (1–8);
 * player hours and the chat on the right (9–12). Narrower, one column in DOM order.
 * A day picked in the activity grid filters the chat and the feed.
 */
export function HistoryPage() {
  const tz = safeTimeZone(useSystemInfo().data?.timezone);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [player, setPlayer] = useState<string | null>(null);
  const clearDay = () => setSelectedDay(null);

  return (
    <div className="flex flex-col gap-4 px-4 py-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-[22px] lg:px-6 lg:py-6">
      <h1 className="sr-only">Історія</h1>
      <ActivityGrid
        selectedDay={selectedDay}
        onSelectDay={setSelectedDay}
        index={1}
        className="min-w-0 lg:col-span-8 lg:row-start-1"
      />
      <PlayerHours
        onPlayer={setPlayer}
        index={2}
        className="min-w-0 lg:col-span-4 lg:col-start-9 lg:row-span-2 lg:row-start-1"
      />
      <TpsChart tz={tz} index={3} className="min-w-0 lg:col-span-8 lg:row-start-2" />
      <EventFeed
        tz={tz}
        day={selectedDay}
        onClearDay={clearDay}
        onPlayer={setPlayer}
        index={4}
        className="min-w-0 lg:col-span-8 lg:row-start-3"
      />
      <ChatLog
        tz={tz}
        day={selectedDay}
        onClearDay={clearDay}
        onPlayer={setPlayer}
        index={5}
        className="min-w-0 lg:col-span-4 lg:col-start-9 lg:row-start-3"
      />
      <PlayerCard nick={player} tz={tz} onClose={() => setPlayer(null)} />
    </div>
  );
}
