import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { uuid } from 'expo-modules-core';
import { useAuth } from '../../state/AuthContext';
import { useDemo } from '../../state/DemoContext';
import { ApiError } from '../../services/api';
import { initialPlots } from '../dashboard/mock';
import { localToday } from './seasonProgress';
import { invalidateFarmPlotsCache, prefetchFarmPlots } from './useFarmPlots';
import {
  farmClient,
  isOpenSeason,
  type Farm,
  type FarmValues,
  type FarmPlot,
  type FarmSeason,
  type PlotValues,
  type SeasonValues,
} from './client';

const demoFarm: Farm = {
  id: 'demo-farm',
  name: 'Nông trại Hòa Khánh',
  address: 'Hòa Khánh, Đà Nẵng',
  manager: '',
  notes: '',
  version: 1,
  plot_count: initialPlots.length,
  area_ha: initialPlots.reduce((total, plot) => total + plot.area, 0),
  plots_without_area: 0,
};
// A 90-day demo season that is always on day 25.
function demoSeasonDates(now = new Date()) {
  const day = (offset: number) =>
    localToday(new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset));
  return { start_date: day(-24), end_date: day(65) };
}
type Workspace = {
  farms: Farm[];
  loaded: boolean;
  loading: boolean;
  error: string;
  busy: boolean;
  demo: boolean;
  selectedFarmId?: string;
  selectFarm: (id: string) => void;
  load: () => Promise<void>;
  loadPlots: (farmId: string) => Promise<FarmPlot[]>;
  loadSeasons: (plotId: string) => Promise<FarmSeason[]>;
  saveFarm: (values: FarmValues, farm?: Farm) => Promise<Farm>;
  deleteFarm: (farm: Farm) => Promise<void>;
  createPlot: (farmId: string, values: PlotValues) => Promise<FarmPlot>;
  savePlot: (plot: FarmPlot, values: PlotValues) => Promise<FarmPlot>;
  setPlotActive: (plot: FarmPlot, active: boolean) => Promise<void>;
  deletePlot: (plot: FarmPlot) => Promise<void>;
  createSeason: (plotId: string, values: SeasonValues) => Promise<FarmSeason>;
  updateSeason: (season: FarmSeason, values: SeasonValues) => Promise<void>;
  endSeason: (season: FarmSeason) => Promise<void>;
  deleteSeason: (season: FarmSeason) => Promise<void>;
};
const Context = createContext<Workspace | null>(null);

function ScopedWorkspace({ token, children }: { token?: string; children: ReactNode }) {
  const { expireSession } = useAuth();
  const demo = !token;
  const [farms, setFarms] = useState<Farm[]>(() => (demo ? [demoFarm] : []));
  const [demoPlots, setDemoPlots] = useState<FarmPlot[]>(() =>
    demo
      ? initialPlots.map(plot => ({
          id: plot.id,
          farm_id: demoFarm.id,
          name: plot.name,
          location_text: '',
          area_ha: plot.area,
        }))
      : [],
  );
  const [demoSeasons, setDemoSeasons] = useState<FarmSeason[]>(() =>
    demo
      ? initialPlots.map(plot => ({
          id: `demo-season-${plot.id}`,
          plot_id: plot.id,
          name: plot.cycle,
          rice_variety: plot.crop,
          status: 'active' as const,
          ...demoSeasonDates(),
        }))
      : [],
  );
  const [selectedFarmId, selectFarm] = useState<string | undefined>(demo ? demoFarm.id : undefined);
  const [loaded, setLoaded] = useState(demo);
  const [loading, setLoading] = useState(!!token);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const readSequence = useRef(0);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      invalidateFarmPlotsCache();
    };
  }, []);

  const failure = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.status === 401 && token)
        void expireSession(token).catch(() => {});
      return error instanceof Error ? error.message : 'Không thể tải dữ liệu. Vui lòng thử lại.';
    },
    [token, expireSession],
  );

  const load = useCallback(() => {
    if (!token) return Promise.resolve();
    const sequence = ++readSequence.current;
    return farmClient
      .farms(token)
      .then(result => {
        if (active.current && sequence === readSequence.current) {
          setFarms(result);
          setLoaded(true);
          setError('');
          selectFarm(current =>
            result.some(farm => farm.id === current) ? current : result[0]?.id,
          );
        }
      })
      .catch(error => {
        if (active.current && sequence === readSequence.current) setError(failure(error));
      })
      .finally(() => {
        if (active.current && sequence === readSequence.current) setLoading(false);
      });
  }, [token, failure]);
  useEffect(() => {
    void load();
  }, [load]);
  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    await load();
    if (!token) setLoading(false);
  }, [load, token]);

  const loadPlots = useCallback(
    async (farmId: string) => {
      try {
        return token
          ? await farmClient.plots(token, farmId)
          : demoPlots.filter(plot => plot.farm_id === farmId);
      } catch (error) {
        failure(error);
        throw error;
      }
    },
    [token, demoPlots, failure],
  );
  const loadSeasons = useCallback(
    async (plotId: string) => {
      try {
        return token
          ? await farmClient.seasons(token, plotId)
          : demoSeasons.filter(season => season.plot_id === plotId);
      } catch (error) {
        failure(error);
        throw error;
      }
    },
    [token, demoSeasons, failure],
  );

  useEffect(() => {
    if (!loaded || !selectedFarmId) return;
    void prefetchFarmPlots({
      farmId: selectedFarmId,
      token,
      loadPlots,
      loadSeasons,
      expireSession,
    }).catch(() => {});
  }, [loaded, selectedFarmId, token, loadPlots, loadSeasons, expireSession]);

  async function mutate<T>(action: () => Promise<T>): Promise<T> {
    if (writing.current) throw new Error('Đang lưu dữ liệu. Vui lòng đợi.');
    writing.current = true;
    setBusy(true);
    readSequence.current++;
    try {
      const result = await action();
      invalidateFarmPlotsCache();
      return result;
    } catch (error) {
      failure(error);
      throw error;
    } finally {
      readSequence.current++;
      writing.current = false;
      if (active.current) {
        setBusy(false);
        setLoading(false);
      }
    }
  }

  function saveFarm(values: FarmValues, farm?: Farm) {
    return mutate(async () => {
      const item: Farm = token
        ? (await farmClient.save(token, values, farm)).item
        : {
            ...values,
            id: farm?.id ?? uuid.v4(),
            version: (farm?.version ?? 0) + 1,
            plot_count: farm?.plot_count ?? 0,
            area_ha: farm?.area_ha ?? 0,
            plots_without_area: farm?.plots_without_area ?? 0,
          };
      if (active.current) {
        setFarms(current =>
          farm ? current.map(old => (old.id === item.id ? item : old)) : [item, ...current],
        );
        selectFarm(item.id);
      }
      return item;
    });
  }
  function deleteFarm(farm: Farm) {
    return mutate(async () => {
      if (farm.plot_count) throw new Error('Chỉ có thể xóa nông trại khi chưa có ruộng.');
      if (token) await farmClient.remove(token, farm);
      if (active.current) {
        setFarms(current => current.filter(item => item.id !== farm.id));
        selectFarm(current => (current === farm.id ? undefined : current));
      }
    });
  }
  function createPlot(farmId: string, values: PlotValues) {
    return mutate(async () => {
      const item: FarmPlot = token
        ? (await farmClient.createPlot(token, farmId, values)).item
        : { ...values, id: uuid.v4(), farm_id: farmId };
      if (active.current) {
        if (!token) setDemoPlots(current => [item, ...current]);
        setFarms(current =>
          current.map(farm =>
            farm.id === farmId
              ? {
                  ...farm,
                  plot_count: farm.plot_count + 1,
                  area_ha: farm.area_ha + (values.area_ha ?? 0),
                  plots_without_area: farm.plots_without_area + (values.area_ha === null ? 1 : 0),
                }
              : farm,
          ),
        );
      }
      return item;
    });
  }
  function savePlot(plot: FarmPlot, values: PlotValues) {
    return mutate(async () => {
      const response = token ? await farmClient.savePlot(token, plot.id, values) : null;
      const item: FarmPlot = response
        ? { ...plot, ...response.item, ...values }
        : { ...plot, ...values };
      if (active.current) {
        if (!token) setDemoPlots(current => current.map(old => (old.id === plot.id ? item : old)));
        setFarms(current =>
          current.map(farm =>
            farm.id === plot.farm_id
              ? {
                  ...farm,
                  area_ha: farm.area_ha + (values.area_ha ?? 0) - (plot.area_ha ?? 0),
                  plots_without_area: Math.max(
                    0,
                    farm.plots_without_area +
                      (values.area_ha === null ? 1 : 0) -
                      (plot.area_ha === null ? 1 : 0),
                  ),
                }
              : farm,
          ),
        );
      }
      return item;
    });
  }
  function setPlotActive(plot: FarmPlot, enabled: boolean) {
    return mutate(async () => {
      if (token) {
        await farmClient.setPlotActive(token, plot.id, enabled);
        return;
      }
      if (!enabled && demoSeasons.some(old => old.plot_id === plot.id && isOpenSeason(old)))
        throw new Error('Hãy kết thúc mùa vụ đang canh tác trước khi ngừng sử dụng ruộng.');
      if (active.current)
        setDemoPlots(current =>
          current.map(old =>
            old.id === plot.id ? { ...old, status: enabled ? 'active' : 'inactive' } : old,
          ),
        );
    });
  }
  function deletePlot(plot: FarmPlot) {
    return mutate(async () => {
      if (!token && demoSeasons.some(season => season.plot_id === plot.id))
        throw new Error('Hãy xóa hết mùa vụ trước khi xóa ruộng.');
      if (token) await farmClient.removePlot(token, plot.id);
      if (active.current) {
        if (!token) setDemoPlots(current => current.filter(item => item.id !== plot.id));
        setFarms(current =>
          current.map(farm =>
            farm.id === plot.farm_id
              ? {
                  ...farm,
                  plot_count: Math.max(0, farm.plot_count - 1),
                  area_ha: Math.max(0, farm.area_ha - (plot.area_ha ?? 0)),
                  plots_without_area: Math.max(
                    0,
                    farm.plots_without_area - (plot.area_ha === null ? 1 : 0),
                  ),
                }
              : farm,
          ),
        );
      }
    });
  }
  function createSeason(plotId: string, values: SeasonValues) {
    return mutate(async () => {
      if (!token && demoSeasons.some(old => old.plot_id === plotId && isOpenSeason(old)))
        throw new Error('Hãy kết thúc mùa vụ hiện tại trước khi thêm mùa mới.');
      const item: FarmSeason = token
        ? (await farmClient.createSeason(token, plotId, values)).item
        : {
            ...values,
            id: uuid.v4(),
            plot_id: plotId,
            end_date: values.end_date || null,
            status: 'active' as const,
          };
      if (!token && active.current) setDemoSeasons(current => [item, ...current]);
      return item;
    });
  }
  function replaceDemoSeason(item: FarmSeason) {
    if (active.current)
      setDemoSeasons(current => current.map(old => (old.id === item.id ? item : old)));
  }
  function updateSeason(season: FarmSeason, values: SeasonValues) {
    return mutate(async () => {
      if (token) await farmClient.updateSeason(token, season.id, values);
      else replaceDemoSeason({ ...season, ...values, end_date: values.end_date || null });
    });
  }
  function endSeason(season: FarmSeason) {
    return mutate(async () => {
      if (token) {
        await farmClient.endSeason(token, season.id);
        return;
      }
      const today = localToday();
      const started = season.start_date <= today;
      replaceDemoSeason({
        ...season,
        status: started ? 'completed' : 'cancelled',
        actual_end_date: started ? today : null,
      });
    });
  }
  function deleteSeason(season: FarmSeason) {
    return mutate(async () => {
      if (isOpenSeason(season)) throw new Error('Hãy kết thúc mùa vụ trước khi xóa.');
      if (token) await farmClient.removeSeason(token, season.id);
      else if (active.current)
        setDemoSeasons(current => current.filter(old => old.id !== season.id));
    });
  }
  return (
    <Context.Provider
      value={{
        farms,
        loaded,
        loading,
        error,
        busy,
        demo,
        selectedFarmId,
        selectFarm,
        load: refresh,
        loadPlots,
        loadSeasons,
        saveFarm,
        deleteFarm,
        createPlot,
        savePlot,
        setPlotActive,
        deletePlot,
        createSeason,
        updateSeason,
        endSeason,
        deleteSeason,
      }}
    >
      {children}
    </Context.Provider>
  );
}

export function FarmWorkspaceProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const { generation } = useDemo();
  return (
    <ScopedWorkspace key={session?.user.id ?? `demo-${generation}`} token={session?.access_token}>
      {children}
    </ScopedWorkspace>
  );
}
export function useFarmWorkspace() {
  const context = useContext(Context);
  if (!context) throw new Error('Missing FarmWorkspaceProvider');
  return context;
}
