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
 * From 1024 px two independent column stacks: activity, TPS and the event feed on the
 * left (8/12); player hours and the chat on the right (4/12), so neither column waits for
 * the other's row heights. Narrower, one column: activity, hours, TPS, feed, chat.
 * A day picked in the activity grid filters the chat and the feed.
 */
export function HistoryPage() {
  const tz = safeTimeZone(useSystemInfo().data?.timezone);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [player, setPlayer] = useState<string | null>(null);
  const clearDay = () => setSelectedDay(null);

  return (
    <div className="flex flex-col gap-4 px-4 py-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-[22px] lg:px-6 lg:py-6">
      <h1 className="sr-only">History</h1>
      {/* Below lg the wrappers vanish (contents) and `order` keeps hours right after activity. */}
      <div
        data-column="main"
        className="contents lg:col-span-8 lg:flex lg:min-w-0 lg:flex-col lg:gap-[22px]"
      >
        <ActivityGrid
          selectedDay={selectedDay}
          onSelectDay={setSelectedDay}
          index={1}
          className="min-w-0 max-lg:order-1"
        />
        <TpsChart tz={tz} index={3} className="min-w-0 max-lg:order-3" />
        <EventFeed
          tz={tz}
          day={selectedDay}
          onClearDay={clearDay}
          onPlayer={setPlayer}
          index={4}
          className="min-w-0 max-lg:order-4"
        />
      </div>
      <div
        data-column="side"
        className="contents lg:col-span-4 lg:flex lg:min-w-0 lg:flex-col lg:gap-[22px]"
      >
        <PlayerHours onPlayer={setPlayer} index={2} className="min-w-0 max-lg:order-2" />
        <ChatLog
          tz={tz}
          day={selectedDay}
          onClearDay={clearDay}
          onPlayer={setPlayer}
          index={5}
          className="min-w-0 max-lg:order-5"
        />
      </div>
      <PlayerCard nick={player} tz={tz} onClose={() => setPlayer(null)} />
    </div>
  );
}
