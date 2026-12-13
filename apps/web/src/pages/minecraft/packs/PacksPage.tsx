import type { PackDetail } from '@sd/shared';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { ErrorNotice } from '../../../components/ErrorNotice';
import { Window } from '../../../components/glass/Window';
import { sortPacks, usePack, usePacks, usePacksAll } from '../../../lib/packs';
import { useSystemInfo } from '../../../lib/system';
import { safeTimeZone } from '../../../lib/time';
import { McTabs } from '../McTabs';
import { AllPacks } from './AllPacks';
import { Awards } from './Awards';
import { Leaderboard } from './Leaderboard';
import { PackChips } from './PackChips';
import { PackFacts } from './PackFacts';
import { PlayerCard } from './PlayerCard';

function Note({ children }: { children: string }) {
  return (
    <Window index={1}>
      <p className="text-[13px] text-mut">{children}</p>
    </Window>
  );
}

function OnePack({ detail, tz }: { detail: PackDetail; tz: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  const player = detail.players.find((p) => p.uuid === picked) ?? detail.players[0];
  return (
    <>
      <PackFacts pack={detail.summary} tz={tz} index={1} />
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-[22px]">
        <Leaderboard
          players={detail.players}
          onPlayer={setPicked}
          index={2}
          className="min-w-0 lg:col-span-7"
        />
        <Awards
          awards={detail.awards}
          onPlayer={(uuid) => detail.players.some((p) => p.uuid === uuid) && setPicked(uuid)}
          index={3}
          className="min-w-0 lg:col-span-5"
        />
      </div>
      {player && <PlayerCard player={player} tz={tz} index={4} />}
    </>
  );
}

/**
 * Minecraft → packs. `?pack=<id>` shows one pack (facts, leaderboard, awards, player card);
 * no or an unknown id shows all packs together. From 1024 px the leaderboard (7/12) and the
 * awards (5/12) sit side by side; narrower, one column.
 */
export function PacksPage() {
  const tz = safeTimeZone(useSystemInfo().data?.timezone);
  const [params, setParams] = useSearchParams();
  const list = usePacks();
  const requested = params.get('pack');
  const packs = list.data?.status === 'ok' ? sortPacks(list.data.packs) : [];
  const selected = packs.some((p) => p.id === requested) ? requested : null;
  const one = usePack(selected);
  const all = usePacksAll();

  const select = (id: string | null) => setParams(id ? { pack: id } : {}, { replace: true });

  let body;
  // A failed refetch keeps showing the data already loaded; the error shows only without data.
  if (list.isPending) body = <Note>loading…</Note>;
  else if (!list.data) body = <ErrorNotice>{list.error!.message}</ErrorNotice>;
  else if (list.data.status === 'scanning') body = <Note>scanning packs…</Note>;
  else if (list.data.status === 'not_configured') body = <Note>packs not configured</Note>;
  else {
    let content;
    if (selected) {
      if (!one.data) {
        content = one.isError ? (
          <ErrorNotice>{one.error.message}</ErrorNotice>
        ) : (
          <Note>loading…</Note>
        );
      } else content = <OnePack key={selected} detail={one.data} tz={tz} />;
    } else if (!all.data) {
      content = all.isError ? (
        <ErrorNotice>{all.error.message}</ErrorNotice>
      ) : (
        <Note>loading…</Note>
      );
    } else if (all.data.status === 'ok') content = <AllPacks data={all.data} tz={tz} />;
    else
      content = (
        <Note>{all.data.status === 'scanning' ? 'scanning packs…' : 'packs not configured'}</Note>
      );
    body = (
      <>
        <PackChips packs={packs} selected={selected} onSelect={select} />
        {content}
      </>
    );
  }

  return (
    <>
      <McTabs />
      <div className="flex flex-col gap-4 px-4 py-4 lg:gap-[22px] lg:px-6 lg:py-6">
        <h1 className="sr-only">Packs</h1>
        {body}
      </div>
    </>
  );
}
