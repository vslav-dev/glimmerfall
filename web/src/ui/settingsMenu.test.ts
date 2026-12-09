import { describe, expect, it } from 'vitest';
import { defaultSettings, SETTING_KEYS } from '@/app/settings';
import { Action } from '@/ui/actions';
import { parentPage, SettingsPage, settingsHtml } from '@/ui/settingsMenu';

const PAGES = Object.values(SettingsPage);
const html = (page: SettingsPage): string => settingsHtml(page, defaultSettings());

describe('settings menu', () => {
  it('shows every setting on exactly one page', () => {
    // a link to a page carries the page's id as its item: only the settings' own rows count here
    const rows = (page: SettingsPage): string =>
      html(page).replaceAll(`data-action="${Action.SettingsPage}" data-item=`, '');
    for (const key of SETTING_KEYS) {
      expect(
        PAGES.filter((page) => rows(page).includes(`data-item="${key}"`)),
        key,
      ).toHaveLength(1);
    }
  });

  it('reaches every page from the root, and Back from each leads to the page that opened it', () => {
    for (const page of PAGES) {
      const parent = parentPage(page);
      if (page === SettingsPage.Root) expect(parent).toBeNull();
      else expect(html(parent!)).toContain(`data-action="${Action.SettingsPage}" data-item="${page}"`);
    }
  });

  it('keeps the reset off the first card', () => {
    expect(html(SettingsPage.Root)).not.toContain(`data-action="${Action.Reset}"`);
  });
});
