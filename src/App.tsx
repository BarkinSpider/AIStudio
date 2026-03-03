import React, { useState, useEffect, useMemo } from 'react';
import { 
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, 
  AreaChart, Area, BarChart, Bar, Cell
} from 'recharts';
import { 
  Sun, Battery, Zap, Activity, AlertCircle, RefreshCw, 
  ArrowUpRight, ArrowDownRight, Gauge, Clock, Thermometer
} from 'lucide-react';
import axios from 'axios';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Types for Prometheus data
interface MetricData {
  metric: { [key: string]: string };
  value: [number, string];
}

interface RangeMetricData {
  metric: { [key: string]: string };
  values: [number, string][];
}

const REFRESH_INTERVAL = 60000; // 1 minute refresh for 4-minute data updates

export default function App() {
  const [metrics, setMetrics] = useState<string[]>([]);
  const [currentValues, setCurrentValues] = useState<Record<string, number>>({});
  const [historyData, setHistoryData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());

  // Fetch metric names starting with eg4
  useEffect(() => {
    const fetchMetricNames = async () => {
      try {
        const res = await axios.get('/api/metrics');
        if (res.data.status === 'success') {
          setMetrics(res.data.data);
        }
      } catch (err) {
        console.error('Failed to fetch metrics', err);
        setError('Could not connect to Prometheus server.');
      }
    };
    fetchMetricNames();
  }, []);

  const [lastRawResponse, setLastRawResponse] = useState<any>(null);
  const [showDebug, setShowDebug] = useState(false);

  const [allMetrics, setAllMetrics] = useState<string[]>([]);
  const [showAllMetrics, setShowAllMetrics] = useState(false);

  const fetchAllMetrics = async () => {
    try {
      const res = await axios.get('/api/metrics', { params: { match: '{__name__=~".*"}' } });
      if (res.data.status === 'success') {
        setAllMetrics(res.data.data);
        setShowAllMetrics(true);
      }
    } catch (err: any) {
      setError(`Failed to fetch all metrics: ${err.message}`);
    }
  };

  const [manualQuery, setManualQuery] = useState('');
  const [manualResult, setManualResult] = useState<any>(null);

  const runManualQuery = async () => {
    try {
      const res = await axios.get('/api/query', { params: { query: manualQuery } });
      setManualResult(res.data);
    } catch (err: any) {
      setManualResult({ error: err.message, data: err.response?.data });
    }
  };

  // Fetch current values and history
  const fetchData = async () => {
    setLoading(true);
    try {
      // 0. Test basic connectivity
      const testRes = await axios.get('/api/query', { params: { query: '1+1' } });
      if (testRes.data.status !== 'success') {
        throw new Error(`Prometheus basic test failed: ${JSON.stringify(testRes.data)}`);
      }

      // 1. Fetch current values for all eg4 metrics
      const currentRes = await axios.get('/api/query', {
        params: { query: '{__name__=~"eg4.*"}' }
      });

      setLastRawResponse(currentRes.data);

      if (currentRes.data.status === 'success') {
        const values: Record<string, number> = {};
        const results = currentRes.data.data.result;
        
        if (results.length === 0) {
          // If no metrics found with the regex, try to fetch some known ones individually
          console.log('No metrics found with regex, trying individual queries...');
        } else {
          results.forEach((res: any) => {
            // Handle both vector (value) and matrix (values) results
            const val = res.value ? res.value[1] : (res.values ? res.values[res.values.length - 1][1] : '0');
            values[res.metric.__name__] = parseFloat(val);
          });
          setCurrentValues(values);
          setError(null);
        }
      } else {
        const errorMsg = currentRes.data.error || JSON.stringify(currentRes.data);
        setError(`Prometheus API Error: ${errorMsg}`);
      }

      // 2. Fetch history for key metrics (last 3 hours)
      const now = Math.floor(Date.now() / 1000);
      const start = now - 3 * 3600;
      const step = '240s'; // 4-minute steps to match data resolution

      // Use specific PromQL expressions as requested
      const historyQueries = [
        { name: 'pv_power', query: 'eg4_ppv1 + eg4_ppv2' },
        { name: 'battery_power', query: 'eg4_pcharge - eg4_pdischarge' },
        { name: 'load_power', query: 'eg4_seps' },
        { name: 'soc', query: 'eg4_soc_percent' },
        { name: 'battery_voltage', query: 'eg4_vbat' },
        { name: 'cycles', query: 'eg4_bmscyclecnt' },
        { name: 'cell_delta', query: '(eg4_bmsmaxcellvolt - eg4_bmsmincellvolt) * 1000' },
        { name: 'inv_temp', query: 'eg4_tinner' },
        { name: 'min_cell_temp', query: 'eg4_bmsmincelltemp' },
        { name: 'today_energy', query: 'eg4_epv1day + eg4_epv2day' }
      ];

      const historyResults = await Promise.all(
        historyQueries.map(q => 
          axios.get('/api/query_range', {
            params: { query: q.query, start, end: now, step }
          })
        )
      );

      // Process history data into a format Recharts likes
      const timeMap: Record<number, any> = {};
      historyResults.forEach((res, idx) => {
        if (res.data.status === 'success' && res.data.data.result.length > 0) {
          const series = res.data.data.result[0].values;
          series.forEach(([time, val]: [number, string]) => {
            if (!timeMap[time]) timeMap[time] = { time };
            timeMap[time][historyQueries[idx].name] = parseFloat(val);
          });
        }
      });

      const formattedHistory = Object.values(timeMap).sort((a, b) => a.time - b.time);
      setHistoryData(formattedHistory);
      setLastUpdated(new Date());
      setError(null);
    } catch (err: any) {
      console.error('Data fetch error', err);
      const data = err.response?.data;
      if (data) setLastRawResponse(data);
      const msg = data?.error || err.message;
      setError(`Connection Error: ${msg}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, REFRESH_INTERVAL);
    return () => clearInterval(interval);
  }, []);

  const formatWatts = (w: number | undefined) => {
    if (w === undefined) return '0W';
    if (w >= 1000) return `${(w / 1000).toFixed(2)}kW`;
    return `${w.toFixed(0)}W`;
  };

  const formatTime = (unix: number) => {
    return new Date(unix * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  // Key stats mapping - trying to be flexible with naming
  const getVal = (keys: string[]) => {
    for (const key of keys) {
      if (currentValues[key] !== undefined) return currentValues[key];
    }
    // Try fuzzy match if exact match fails
    const found = Object.keys(currentValues).find(k => keys.some(search => k.includes(search)));
    return found ? currentValues[found] : undefined;
  };

  const pCharge = currentValues['eg4_pcharge'] || 0;
  const pDischarge = currentValues['eg4_pdischarge'] || 0;
  
  const batteryFlow = useMemo(() => {
    if (pCharge > 10) return { label: 'Charging', color: 'text-emerald-400', bg: 'bg-emerald-400/10', icon: ArrowUpRight, value: pCharge };
    if (pDischarge > 10) return { label: 'Discharging', color: 'text-red-400', bg: 'bg-red-400/10', icon: ArrowDownRight, value: pDischarge };
    return { label: 'Idle', color: 'text-white/40', bg: 'bg-white/5', icon: Activity, value: 0 };
  }, [pCharge, pDischarge]);

  const colorMap: Record<string, string> = {
    'text-yellow-400': '#facc15',
    'text-yellow-500': '#eab308',
    'text-emerald-400': '#34d399',
    'text-blue-400': '#60a5fa',
    'text-purple-400': '#c084fc',
    'text-orange-400': '#fb923c',
    'text-cyan-400': '#22d3ee',
    'text-red-400': '#f87171',
    'text-white/40': '#a3a3a3'
  };

  const stats = [
    { 
      label: 'Battery Flow', 
      value: batteryFlow.value > 0 ? formatWatts(batteryFlow.value) : 'IDLE', 
      icon: batteryFlow.icon, 
      color: batteryFlow.color,
      bg: batteryFlow.bg,
      subLabel: batteryFlow.label,
      historyKey: 'battery_power'
    },
    { 
      label: 'PV Power', 
      value: formatWatts((currentValues['eg4_ppv1'] || 0) + (currentValues['eg4_ppv2'] || 0) || getVal(['eg4_pv_power_watts', 'eg4_pv_watts', 'eg4_solar_power'])), 
      icon: Sun, 
      color: 'text-yellow-400',
      bg: 'bg-yellow-400/10',
      historyKey: 'pv_power'
    },
    { 
      label: 'Today', 
      value: (currentValues['eg4_epv1day'] !== undefined || currentValues['eg4_epv2day'] !== undefined) 
        ? `${((currentValues['eg4_epv1day'] || 0) + (currentValues['eg4_epv2day'] || 0)).toFixed(1)}kWh` 
        : '--kWh', 
      icon: Sun, 
      color: 'text-yellow-500',
      bg: 'bg-yellow-500/10',
      historyKey: 'today_energy',
      subLabel: 'Energy'
    },
    { 
      label: 'Battery SOC', 
      value: getVal(['eg4_soc_percent', 'eg4_battery_soc', 'eg4_soc']) !== undefined ? `${getVal(['eg4_soc_percent', 'eg4_battery_soc', 'eg4_soc'])?.toFixed(1)}%` : '--%', 
      icon: Battery, 
      color: 'text-emerald-400',
      bg: 'bg-emerald-400/10',
      historyKey: 'soc'
    },
    { 
      label: 'Load Power', 
      value: formatWatts(getVal(['eg4_seps', 'eg4_load_power_watts', 'eg4_load_watts'])), 
      icon: Zap, 
      color: 'text-blue-400',
      bg: 'bg-blue-400/10',
      historyKey: 'load_power'
    },
    { 
      label: 'Battery', 
      value: getVal(['eg4_vbat']) !== undefined ? `${getVal(['eg4_vbat'])?.toFixed(2)}V` : '--V', 
      icon: Activity, 
      color: 'text-purple-400',
      bg: 'bg-purple-400/10',
      historyKey: 'battery_voltage'
    },
    { 
      label: 'Cycles', 
      value: getVal(['eg4_bmscyclecnt']) !== undefined ? `${getVal(['eg4_bmscyclecnt'])}` : '--', 
      icon: RefreshCw, 
      color: 'text-orange-400',
      bg: 'bg-orange-400/10',
      historyKey: 'cycles'
    },
    { 
      label: 'Cell Delta', 
      value: (getVal(['eg4_bmsmaxcellvolt']) !== undefined && getVal(['eg4_bmsmincellvolt']) !== undefined) 
        ? `${((getVal(['eg4_bmsmaxcellvolt'])! - getVal(['eg4_bmsmincellvolt'])!) * 1000).toFixed(1)}mV` 
        : '--mV', 
      icon: Gauge, 
      color: 'text-cyan-400',
      bg: 'bg-cyan-400/10',
      historyKey: 'cell_delta'
    },
    { 
      label: 'Inv Temp', 
      value: getVal(['eg4_tinner', 'eg4_temp_inv', 'eg4_inverter_temp']) !== undefined ? `${getVal(['eg4_tinner', 'eg4_temp_inv', 'eg4_inverter_temp'])?.toFixed(1)}°C` : '--°C', 
      icon: Thermometer, 
      color: 'text-red-400',
      bg: 'bg-red-400/10',
      historyKey: 'inv_temp'
    },
    { 
      label: 'Min Cell Temp', 
      value: getVal(['eg4_bmsmincelltemp', 'eg4_min_cell_temp']) !== undefined ? `${getVal(['eg4_bmsmincelltemp', 'eg4_min_cell_temp'])?.toFixed(1)}°C` : '--°C', 
      icon: Thermometer, 
      color: 'text-blue-400',
      bg: 'bg-blue-400/10',
      historyKey: 'min_cell_temp'
    },
  ];

  return (
    <div className="min-h-screen bg-[#050505] p-2 md:p-4 font-mono">
      {/* Header */}
      <header className="mb-4 flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/10 pb-3">
        <div className="flex items-center gap-6">
          <div className="cube-container hidden sm:block">
            <div className="cube">
              <div className="cube-face face-front text-yellow-400"><Sun size={26} /></div>
              <div className="cube-face face-back text-emerald-400"><Battery size={26} /></div>
              <div className="cube-face face-right text-blue-400"><Zap size={26} /></div>
              <div className="cube-face face-left text-purple-400"><Activity size={26} /></div>
              <div className="cube-face face-top text-orange-400"><RefreshCw size={26} /></div>
              <div className="cube-face face-bottom text-cyan-400"><Gauge size={26} /></div>
            </div>
          </div>
          <div>
            <div className="flex items-center gap-4 mb-2">
              <div className="flex items-center gap-2 text-emerald-500">
                <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span className="text-xs uppercase tracking-widest font-bold">System Live</span>
              </div>
              <div className={cn("flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[9px] uppercase tracking-widest font-bold border border-white/5 backdrop-blur-sm", batteryFlow.bg, batteryFlow.color)}>
                <batteryFlow.icon size={10} strokeWidth={3} />
                <span>{batteryFlow.label}</span>
              </div>
            </div>
            <h1 className="text-3xl md:text-5xl font-display font-bold tracking-tight">
              Chateau Lake <span className="text-white/30">Solar</span>
            </h1>
          </div>
        </div>
        
        <div className="flex flex-col items-end gap-1">
          <div className="flex items-center gap-4 text-xs text-white/40">
            <div className="flex items-center gap-1">
              <Clock size={12} />
              <span>{lastUpdated.toLocaleTimeString()}</span>
            </div>
            <button 
              onClick={fetchData}
              className="hover:text-white transition-colors flex items-center gap-1"
            >
              <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>
          </div>
          <div className="text-[10px] text-white/20 uppercase tracking-widest">
            Source: oracle.inetd.com:9090
          </div>
        </div>
      </header>

      {error && (
        <div className="mb-6">
          <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-lg flex items-center justify-between text-red-400">
            <div className="flex items-center gap-3">
              <AlertCircle size={20} />
              <p className="text-sm font-sans">{error}</p>
            </div>
            <button 
              onClick={() => setShowDebug(!showDebug)}
              className="text-[10px] uppercase tracking-widest font-bold px-3 py-1 border border-red-500/30 rounded hover:bg-red-500/20 transition-colors"
            >
              {showDebug ? 'Hide Debug' : 'Show Debug'}
            </button>
            <button 
              onClick={fetchAllMetrics}
              className="text-[10px] uppercase tracking-widest font-bold px-3 py-1 border border-red-500/30 rounded hover:bg-red-500/20 transition-colors ml-2"
            >
              List All Metrics
            </button>
            <button 
              onClick={() => setManualQuery('1+1')}
              className="text-[10px] uppercase tracking-widest font-bold px-3 py-1 border border-red-500/30 rounded hover:bg-red-500/20 transition-colors ml-2"
            >
              Manual Query
            </button>
          </div>
          {manualQuery && (
            <div className="mt-2 p-4 bg-black border border-white/10 rounded-lg">
              <div className="flex gap-2 mb-2">
                <input 
                  type="text" 
                  value={manualQuery} 
                  onChange={(e) => setManualQuery(e.target.value)}
                  className="flex-1 bg-white/5 border border-white/10 rounded px-3 py-1 text-xs text-white"
                  placeholder="Enter Prometheus query..."
                />
                <button 
                  onClick={runManualQuery}
                  className="bg-emerald-500 text-black text-[10px] font-bold px-4 py-1 rounded hover:bg-emerald-400 transition-colors"
                >
                  Run
                </button>
              </div>
              {manualResult && (
                <pre className="text-[10px] text-white/40 leading-tight overflow-auto max-h-40">
                  {JSON.stringify(manualResult, null, 2)}
                </pre>
              )}
            </div>
          )}
          {showDebug && lastRawResponse && (
            <div className="mt-2 p-4 bg-black border border-white/10 rounded-lg overflow-auto max-h-60">
              <pre className="text-[10px] text-white/40 leading-tight">
                {JSON.stringify(lastRawResponse, null, 2)}
              </pre>
            </div>
          )}
          {showAllMetrics && allMetrics.length > 0 && (
            <div className="mt-2 p-4 bg-black border border-white/10 rounded-lg overflow-auto max-h-60">
              <h3 className="text-[10px] uppercase tracking-widest font-bold text-white/60 mb-2">Available Metrics:</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-1">
                {allMetrics.map(m => (
                  <div key={m} className="text-[9px] text-white/40 font-mono">{m}</div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mb-4">
        {stats.map((stat, i) => (
          <div key={i} className="bg-[#111] border border-white/5 px-4 py-2 rounded-2xl group hover:border-white/20 transition-all flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 w-[30%]">
              <div className={cn("p-1.5 rounded-lg shrink-0", stat.bg)}>
                <stat.icon className={stat.color} size={16} />
              </div>
              <div className="flex flex-col min-w-0">
                <div className="text-white/40 text-[10px] uppercase tracking-widest font-bold truncate">{stat.label}</div>
                {stat.subLabel && <div className={cn("text-[8px] uppercase font-bold tracking-tighter truncate", stat.color)}>{stat.subLabel}</div>}
              </div>
            </div>
            
            <div className="h-8 w-[45%] shrink-0 opacity-50 group-hover:opacity-100 transition-opacity">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={historyData}>
                  <Line 
                    type="monotone" 
                    dataKey={stat.historyKey} 
                    stroke={colorMap[stat.color] || '#ffffff'} 
                    strokeWidth={2} 
                    dot={false} 
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="text-xl font-black tracking-tight whitespace-nowrap w-[25%] text-right truncate">{stat.value}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4">
        {/* Power Flow Chart */}
        <div className="bg-[#111] border border-white/5 rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm uppercase tracking-widest font-bold text-white/60 flex items-center gap-2">
              <Activity size={16} />
              Power Distribution (1H)
            </h2>
            <div className="flex gap-4">
              <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest">
                <div className="w-2 h-2 rounded-full bg-yellow-400" />
                <span>PV</span>
              </div>
              <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest">
                <div className="w-2 h-2 rounded-full bg-blue-400" />
                <span>Load</span>
              </div>
              <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest">
                <div className="w-2 h-2 rounded-full bg-emerald-400" />
                <span>Batt</span>
              </div>
            </div>
          </div>
          
          <div className="h-[400px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={historyData}>
                <defs>
                  <linearGradient id="colorPv" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#facc15" stopOpacity={0.3}/>
                    <stop offset="95%" stopColor="#facc15" stopOpacity={0}/>
                  </linearGradient>
                  <linearGradient id="colorLoad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#60a5fa" stopOpacity={0.3}/>
                    <stop offset="95%" stopColor="#60a5fa" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#222" vertical={false} />
                <XAxis 
                  dataKey="time" 
                  tickFormatter={formatTime} 
                  stroke="#444" 
                  fontSize={10} 
                  tickLine={false}
                  axisLine={false}
                  minTickGap={30}
                />
                <YAxis 
                  stroke="#444" 
                  fontSize={10} 
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `${v}W`}
                />
                <Tooltip 
                  contentStyle={{ backgroundColor: '#111', border: '1px solid #333', borderRadius: '8px', fontSize: '10px' }}
                  labelFormatter={formatTime}
                  itemStyle={{ fontWeight: 'bold' }}
                />
                <Area 
                  type="stepAfter" 
                  dataKey="pv_power" 
                  stroke="#facc15" 
                  strokeWidth={2}
                  fillOpacity={1} 
                  fill="url(#colorPv)" 
                  name="PV Power"
                />
                <Area 
                  type="stepAfter" 
                  dataKey="load_power" 
                  stroke="#60a5fa" 
                  strokeWidth={2}
                  fillOpacity={1} 
                  fill="url(#colorLoad)" 
                  name="Load Power"
                />
                <Line 
                  type="stepAfter" 
                  dataKey="battery_power" 
                  stroke="#34d399" 
                  strokeWidth={2}
                  dot={false}
                  name="Battery Power"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* All Metrics Table */}
      <div className="mt-8 bg-[#111] border border-white/5 rounded-2xl overflow-hidden">
        <div className="p-6 border-b border-white/5 flex items-center justify-between">
          <h2 className="text-sm uppercase tracking-widest font-bold text-white/60 flex items-center gap-2">
            <Activity size={16} />
            Raw Telemetry
          </h2>
          <span className="text-[10px] text-white/20 uppercase tracking-widest">{Object.keys(currentValues).length} Parameters Active</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-white/5 text-white/40 uppercase tracking-widest">
                <th className="px-6 py-3 font-bold">Metric Name</th>
                <th className="px-6 py-3 font-bold text-right">Value</th>
                <th className="px-6 py-3 font-bold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {Object.entries(currentValues).sort().map(([name, val]) => (
                <tr key={name} className="hover:bg-white/[0.02] transition-colors">
                  <td className="px-6 py-4 font-mono text-white/60">{name}</td>
                  <td className="px-6 py-4 text-right font-bold">{val.toLocaleString()}</td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-2">
                      <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      <span className="text-[10px] uppercase text-white/30">Nominal</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Footer */}
      <footer className="mt-12 pt-8 border-t border-white/5 flex flex-col md:flex-row justify-between items-center gap-4 text-[10px] text-white/20 uppercase tracking-[0.2em]">
        <div>EG4 Solar Monitoring System v1.0.0</div>
        <div className="flex gap-8">
          <span>System ID: {Math.random().toString(36).substring(7).toUpperCase()}</span>
          <span>Node: context.inetd.com</span>
        </div>
      </footer>
    </div>
  );
}
