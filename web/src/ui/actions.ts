/** What a tap on a screen asks the game to do: every `data-action` in the DOM layer is one of these. */
export const Action = {
  Play: 'play',
  Goals: 'goals',
  Pause: 'pause',
  Resume: 'resume',
  Restart: 'restart',
  Menu: 'menu',
  Next: 'next',
  ExtraMoves: 'extra-moves',
  Retry: 'retry',
  Settings: 'settings',
  /** a page of the settings, named by its `data-item` */
  SettingsPage: 'settings-page',
  Back: 'back',
  /** a setting's row, named by its `data-item`: a switch flips, a stepper's − and + walk its values */
  SettingSwitch: 'setting-switch',
  SettingDown: 'setting-down',
  SettingUp: 'setting-up',
  Reset: 'reset',
  Sounds: 'sounds',
  SoundPrev: 'sound-prev',
  SoundNext: 'sound-next',
  SoundPlay: 'sound-play',
  Effects: 'effects',
  ToggleEffect: 'toggle-effect',
  Star: 'use-star',
  Meteor: 'use-meteor',
  Supernova: 'use-supernova',
  Update: 'update',
  UpdateLater: 'update-later',
  ApplyUpdate: 'apply-update',
  GiveUp: 'give-up',
  Help: 'help',
  Achievements: 'achievements',
  Leaderboard: 'leaderboard',
  /** the leaderboard's "?": how the points are made, over it */
  LeaderboardInfo: 'leaderboard-info',
  CloseLeaderboardInfo: 'close-leaderboard-info',
  /** past a congratulation, on to what the level's end shows */
  Continue: 'continue',
} as const;
export type Action = (typeof Action)[keyof typeof Action];
