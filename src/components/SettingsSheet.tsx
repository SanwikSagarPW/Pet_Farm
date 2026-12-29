import { disclaimer } from '../game/content';
import { useGame } from '../game/store';
import { emptyProgress, saveProgress } from '../game/progress';
import { Sheet } from './Sheet';

export function SettingsSheet() {
  const { settings, setSettings, openSettings } = useGame();
  const close = () => openSettings(false);
  return (
    <Sheet title="Settings" onClose={close}>
      <div className="grid gap-4 land:grid-cols-2 land:gap-3">
        <label className="inset rounded-3xl p-3">
          <span className="font-display font-extrabold">Music</span>
          <input className="w-full" type="range" min={0} max={1} step={0.1} value={settings.music} onChange={(e) => setSettings({ music: Number(e.target.value) })} aria-label="Music volume" />
        </label>
        <label className="inset rounded-3xl p-3">
          <span className="font-display font-extrabold">Sounds</span>
          <input className="w-full" type="range" min={0} max={1} step={0.1} value={settings.sfx} onChange={(e) => setSettings({ sfx: Number(e.target.value) })} aria-label="Sound effects volume" />
        </label>
        <button
          type="button"
          className="justify-self-start text-sm font-bold text-mist underline underline-offset-4"
          onClick={() => {
            if (!confirm('Start again? This clears all stars, awards and progress.')) return;
            const fresh = emptyProgress();
            saveProgress(fresh);
            useGame.setState({ progress: fresh });
          }}
        >
          Reset progress
        </button>
        <p className="text-xs text-mist land:col-span-2">
          {disclaimer} Nutrition values: USDA FoodData Central and Feedipedia. Progress is saved only on this device.
        </p>
      </div>
    </Sheet>
  );
}
