export function Wallpaper() {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none"
      style={{ position: 'fixed', inset: 0, zIndex: -1, width: '100%', height: '100%' }}
      viewBox="0 0 1440 860"
      preserveAspectRatio="xMidYMax slice"
    >
      <defs>
        <linearGradient id="wallpaper-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--bg2)" />
          <stop offset="1" stopColor="var(--s0)" />
        </linearGradient>
      </defs>
      <rect width="1440" height="860" fill="url(#wallpaper-sky)" />
      <path
        d="M0 520 L140 380 L230 450 L380 250 L520 430 L640 330 L760 470 L900 280 L1040 420 L1160 300 L1300 440 L1440 360 L1440 860 L0 860Z"
        fill="var(--s1)"
        opacity=".55"
      />
      <path
        d="M0 640 L120 540 L260 620 L420 500 L560 610 L720 520 L880 640 L1020 540 L1180 630 L1320 550 L1440 600 L1440 860 L0 860Z"
        fill="var(--s0)"
        opacity=".9"
      />
      <path
        d="M0 760 L60 700 L90 740 L150 690 L200 750 L260 700 L330 760 L400 710 L470 770 L560 720 L640 780 L720 730 L800 790 L900 730 L980 780 L1080 720 L1160 790 L1250 740 L1340 780 L1440 730 L1440 860 L0 860Z"
        fill="var(--bg2)"
      />
    </svg>
  );
}
