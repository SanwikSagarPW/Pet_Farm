import { animals, disclaimer, foods } from '../game/content';
import { useGame } from '../game/store';
import { emptyProgress, saveProgress } from '../game/progress';
import { Icon } from './Icons';
import { Sheet } from './Sheet';

function Stat({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="rounded-3xl bg-white p-3 text-center">
      <div className="font-display text-2xl font-black">{value}</div>
      <div className="text-xs font-semibold text-bark-soft">{label}</div>
    </div>
  );
}

export function SettingsSheet() {
  const { settings, setSettings, openSettings, progress } = useGame();
  const close = () => openSettings(false);
  return (
    <Sheet title="Settings" onClose={close}>
      <div className="flex flex-col gap-4">
        <label className="rounded-3xl bg-white p-3">
          <span className="font-display font-extrabold">Music</span>
          <input className="w-full" type="range" min={0} max={1} step={0.1} value={settings.music} onChange={(e) => setSettings({ music: Number(e.target.value) })} aria-label="Music volume" />
        </label>
        <label className="rounded-3xl bg-white p-3">
          <span className="font-display font-extrabold">Sounds</span>
          <input className="w-full" type="range" min={0} max={1} step={0.1} value={settings.sfx} onChange={(e) => setSettings({ sfx: Number(e.target.value) })} aria-label="Sound effects volume" />
        </label>

        <div>
          <h3 className="mb-2 flex items-center gap-1 font-black">
            <Icon.Star size={20} /> My progress
          </h3>
          <div className="grid grid-cols-3 gap-2">
            <Stat value={progress.stars} label="Stars" />
            <Stat value={`${progress.animals.length}/${animals.length}`} label="Pets fed" />
            <Stat value={`${progress.foods.length}/${foods.length}`} label="Foods found" />
            <Stat value={progress.facts.length} label="Facts learned" />
            <Stat value={progress.challenges} label="Games done" />
          </div>
          <button
            type="button"
            className="mt-3 text-sm font-bold text-bark-soft underline"
            onClick={() => {
              if (!confirm('Start again? This clears all stars and progress.')) return;
              const fresh = emptyProgress();
              saveProgress(fresh);
              useGame.setState({ progress: fresh });
            }}
          >
            Reset progress
          </button>
        </div>
        <p className="text-xs text-bark-soft">
          {disclaimer} Nutrition values: USDA FoodData Central and Feedipedia. Progress is saved only on this device.
        </p>
      </div>
    </Sheet>
  );
}
