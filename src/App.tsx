import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlarmClock, ArrowDownRight, ArrowRight, Bell, BookOpen, Check, CheckCheck,
  ChevronDown, Circle, Clock3, Coffee, Edit2, Flame, Home, ListChecks, Menu,
  Pause, Play, Plus, QrCode, RotateCcw, Settings2, ShieldCheck, Sparkles,
  Trash2, TrendingUp, Volume2, X, type LucideIcon,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import type { Dispatch, ReactNode, SetStateAction } from "react";

type StudyItem = {
  id: string;
  title: string;
  subject: string;
  minutes: number;
  priority: number;
  dueDate: string;
};
type WakeLog = { date: string; scheduled: string; authenticatedAt: string | null; success: boolean };
type StudyLog = { date: string; completedIds: string[]; actualSeconds: number; finished: boolean };
type TimerState = { date: string; elapsedSeconds: number; startedAt: number | null };
type AppData = {
  wake: { enabledDays: number[]; time: string; qrValue: string };
  wakeLogs: Record<string, WakeLog>;
  supplyTemplates: Record<number, string[]>;
  suppliesByDate: Record<string, { items: string[]; checked: string[] }>;
  studyTemplates: Record<number, StudyItem[]>;
  studyByDate: Record<string, StudyLog>;
  timer: TimerState | null;
};

const STORAGE_KEY = "wadada-data-v1";
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const weekdayNames = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const supplyDefaults: Record<number, string[]> = {
  0: [], 1: ["영단어장", "필통", "체육복"], 2: ["영단어장", "필통"],
  3: ["영단어장", "필통", "스피킹 숙제", "리더십 숙제"], 4: ["영단어장", "필통"],
  5: ["영단어장", "필통", "수학 숙제", "컴퓨터"], 6: [],
};
const makeStudyItem = (title: string, subject: string, minutes: number, priority = 2): StudyItem => ({
  id: crypto.randomUUID(), title, subject, minutes, priority, dueDate: "",
});
const studyDefaults: Record<number, StudyItem[]> = {
  0: [], 1: [makeStudyItem("영단어 외우기", "영어", 20)], 2: [makeStudyItem("영단어 외우기", "영어", 20), makeStudyItem("스피킹 숙제", "영어", 40, 3)],
  3: [makeStudyItem("영단어 외우기", "영어", 20)], 4: [makeStudyItem("영단어 외우기", "영어", 20), makeStudyItem("코딩 숙제", "코딩", 40, 3)],
  5: [makeStudyItem("영단어 외우기", "영어", 20)], 6: [],
};
const initialData = (): AppData => ({
  wake: { enabledDays: [1, 2, 3, 4, 5], time: "06:40", qrValue: "wadada-daeun-bathroom-v1" },
  wakeLogs: {},
  supplyTemplates: supplyDefaults,
  suppliesByDate: {},
  studyTemplates: studyDefaults,
  studyByDate: {},
  timer: null,
});
const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const parseTime = (time: string) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};
const readData = (): AppData => {
  const defaults = initialData();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const saved = JSON.parse(raw) as Partial<AppData>;
    return {
      ...defaults, ...saved,
      wake: { ...defaults.wake, ...saved.wake },
      supplyTemplates: { ...defaults.supplyTemplates, ...saved.supplyTemplates },
      suppliesByDate: saved.suppliesByDate ?? {},
      studyTemplates: { ...defaults.studyTemplates, ...saved.studyTemplates },
      studyByDate: saved.studyByDate ?? {},
      wakeLogs: saved.wakeLogs ?? {},
      timer: saved.timer ?? null,
    };
  } catch {
    return defaults;
  }
};
const formatDuration = (seconds: number) => `${Math.floor(seconds / 60).toString().padStart(2, "0")}:${Math.floor(seconds % 60).toString().padStart(2, "0")}`;
const relativeDate = (date: Date) => date.toLocaleDateString("en-US", { month: "long", day: "numeric" });
const formatClock = (time: string) => {
  const [hours, minutes] = time.split(":").map(Number);
  return { hour: String(hours % 12 || 12), minute: String(minutes).padStart(2, "0"), period: hours >= 12 ? "PM" : "AM" };
};

type Page = "HOME" | "WAKE UP" | "READY" | "NIGHT STUDY" | "RECORD";
const navItems: { name: Page; icon: LucideIcon }[] = [
  { name: "HOME", icon: Home }, { name: "WAKE UP", icon: AlarmClock },
  { name: "READY", icon: ListChecks }, { name: "NIGHT STUDY", icon: BookOpen },
  { name: "RECORD", icon: TrendingUp },
];

export default function App() {
  const [data, setData] = useState<AppData>(readData);
  const [page, setPage] = useState<Page>("HOME");
  const [now, setNow] = useState(new Date());
  const [showQr, setShowQr] = useState(false);
  const [scanValue, setScanValue] = useState("");
  const [scanMessage, setScanMessage] = useState("");
  const [cameraError, setCameraError] = useState("");
  const [cameraActive, setCameraActive] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const alarmAudioRef = useRef<AudioContext | null>(null);

  const todayKey = dateKey(now);
  const weekday = now.getDay();
  const supply = data.suppliesByDate[todayKey] ?? { items: data.supplyTemplates[weekday] ?? [], checked: [] };
  const studyItems = data.studyTemplates[weekday] ?? [];
  const studyLog = data.studyByDate[todayKey] ?? { date: todayKey, completedIds: [], actualSeconds: 0, finished: false };
  const wakeLog = data.wakeLogs[todayKey];
  const timer = data.timer?.date === todayKey ? data.timer : null;
  const timerElapsed = timer ? timer.elapsedSeconds + (timer.startedAt ? Math.max(0, Math.floor((now.getTime() - timer.startedAt) / 1000)) : 0) : 0;
  const timerRemaining = Math.max(0, 3600 - timerElapsed);
  const wakeDue = data.wake.enabledDays.includes(weekday) && parseTime(data.wake.time) <= now.getHours() * 60 + now.getMinutes();
  const alarmRinging = wakeDue && (!wakeLog || (!wakeLog.success && !wakeLog.authenticatedAt));
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowItems = data.supplyTemplates[tomorrow.getDay()] ?? [];
  const completeCount = supply.checked.length;
  const remainingCount = Math.max(0, supply.items.length - completeCount);
  const recommended = useMemo(() => {
    const remaining = [...studyItems].filter(item => !studyLog.completedIds.includes(item.id));
    return remaining.sort((a, b) => {
      const urgency = (item: StudyItem) => item.dueDate ? Math.max(0, 7 - Math.ceil((new Date(`${item.dueDate}T00:00:00`).getTime() - now.getTime()) / 86400000)) : 0;
      return b.priority - a.priority || urgency(b) - urgency(a) || b.minutes - a.minutes;
    }).map(item => ({ ...item, recommendedMinutes: 0 })).reduce((result, item) => {
      const assigned = Math.min(item.minutes, Math.max(0, 60 - result.reduce((sum, current) => sum + current.recommendedMinutes, 0)));
      result.push({ ...item, recommendedMinutes: assigned });
      return result;
    }, [] as (StudyItem & { recommendedMinutes: number })[]);
  }, [studyItems, studyLog.completedIds, now]);
  const plannedTotal = studyItems.reduce((sum, item) => sum + item.minutes, 0);
  const displayName = now.getHours() < 12 ? "Good morning" : now.getHours() < 18 ? "Good afternoon" : "Good evening";

  useEffect(() => {
    const tick = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(tick);
  }, []);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }, [data]);
  useEffect(() => {
    if (!alarmRinging || !soundEnabled) return;
    let oscillator: OscillatorNode | undefined;
    let gain: GainNode | undefined;
    const audio = alarmAudioRef.current ?? new AudioContext();
    alarmAudioRef.current = audio;
    const siren = () => {
      if (audio.state === "suspended") void audio.resume();
      oscillator = audio.createOscillator();
      gain = audio.createGain();
      oscillator.type = "sawtooth";
      oscillator.frequency.setValueAtTime(640, audio.currentTime);
      oscillator.frequency.linearRampToValueAtTime(1050, audio.currentTime + 0.6);
      oscillator.frequency.linearRampToValueAtTime(640, audio.currentTime + 1.2);
      gain.gain.setValueAtTime(0.06, audio.currentTime);
      oscillator.connect(gain); gain.connect(audio.destination);
      oscillator.start();
      oscillator.stop(audio.currentTime + 1.25);
    };
    siren();
    const interval = window.setInterval(siren, 1500);
    return () => { window.clearInterval(interval); oscillator?.stop(); gain?.disconnect(); };
  }, [alarmRinging, soundEnabled]);
  useEffect(() => {
    if (!alarmRinging || !("Notification" in window) || Notification.permission !== "granted") return;
    const notification = new Notification("WAKE UP, DAEUN!", { body: "Go to the bathroom and scan the QR code." });
    return () => notification.close();
  }, [alarmRinging]);
  useEffect(() => {
    if (!wakeDue || wakeLog || !data.wake.enabledDays.includes(weekday)) return;
    setData(current => current.wakeLogs[todayKey] ? current : {
      ...current, wakeLogs: { ...current.wakeLogs, [todayKey]: { date: todayKey, scheduled: current.wake.time, authenticatedAt: null, success: false } },
    });
  }, [wakeDue, wakeLog, data.wake.enabledDays, weekday, todayKey]);
  useEffect(() => {
    if (!timer || timerRemaining > 0 || !timer.startedAt) return;
    setData(current => ({
      ...current,
      studyByDate: { ...current.studyByDate, [todayKey]: { ...studyLog, finished: true, actualSeconds: Math.max(studyLog.actualSeconds, 3600) } },
      timer: { date: todayKey, elapsedSeconds: 3600, startedAt: null },
    }));
  }, [timerRemaining, timer, todayKey]);
  useEffect(() => () => streamRef.current?.getTracks().forEach(track => track.stop()), []);

  const save = (update: (current: AppData) => AppData) => setData(update);
  const setSupplyItems = (items: string[]) => save(current => ({
    ...current,
    suppliesByDate: { ...current.suppliesByDate, [todayKey]: { items, checked: (current.suppliesByDate[todayKey]?.checked ?? []).filter(item => items.includes(item)) } },
  }));
  const toggleSupply = (item: string) => save(current => {
    const daily = current.suppliesByDate[todayKey] ?? { items: current.supplyTemplates[weekday] ?? [], checked: [] };
    const checked = daily.checked.includes(item) ? daily.checked.filter(value => value !== item) : [...daily.checked, item];
    return { ...current, suppliesByDate: { ...current.suppliesByDate, [todayKey]: { ...daily, checked } } };
  });
  const addSupply = () => {
    const value = window.prompt("Add an item to today's checklist");
    if (value?.trim()) setSupplyItems([...supply.items, value.trim()]);
  };
  const editSupply = (item: string) => {
    const value = window.prompt("Edit checklist item", item);
    if (value?.trim()) setSupplyItems(supply.items.map(current => current === item ? value.trim() : current));
  };
  const removeSupply = (item: string) => setSupplyItems(supply.items.filter(value => value !== item));
  const updateTemplate = (day: number, items: string[]) => save(current => ({
    ...current, supplyTemplates: { ...current.supplyTemplates, [day]: items },
  }));
  const updateStudyItems = (day: number, items: StudyItem[]) => save(current => ({
    ...current, studyTemplates: { ...current.studyTemplates, [day]: items },
  }));
  const promptStudyItem = (existing?: StudyItem) => {
    const title = window.prompt("Study title", existing?.title ?? "");
    if (!title?.trim()) return;
    const subject = window.prompt("Subject", existing?.subject ?? "");
    if (subject === null) return;
    const minutesInput = window.prompt("Estimated minutes", String(existing?.minutes ?? 20));
    if (minutesInput === null) return;
    const minutes = Number(minutesInput);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 600) { window.alert("Enter a duration between 1 and 600 minutes."); return; }
    const priorityInput = window.prompt("Importance (1 = low, 2 = normal, 3 = high)", String(existing?.priority ?? 2));
    if (priorityInput === null) return;
    const priority = Number(priorityInput);
    if (![1, 2, 3].includes(priority)) { window.alert("Importance must be 1, 2, or 3."); return; }
    const dueDate = window.prompt("Deadline (YYYY-MM-DD, optional)", existing?.dueDate ?? "");
    if (dueDate === null) return;
    const item = { id: existing?.id ?? crypto.randomUUID(), title: title.trim(), subject: subject.trim(), minutes, priority, dueDate: dueDate.trim() };
    updateStudyItems(weekday, existing ? studyItems.map(value => value.id === existing.id ? item : value) : [...studyItems, item]);
  };
  const toggleStudy = (id: string) => save(current => {
    const log = current.studyByDate[todayKey] ?? { date: todayKey, completedIds: [], actualSeconds: 0, finished: false };
    const completedIds = log.completedIds.includes(id) ? log.completedIds.filter(value => value !== id) : [...log.completedIds, id];
    return { ...current, studyByDate: { ...current.studyByDate, [todayKey]: { ...log, completedIds } } };
  });
  const startTimer = () => save(current => {
    const previous = current.timer?.date === todayKey ? current.timer : { date: todayKey, elapsedSeconds: 0, startedAt: null };
    return { ...current, timer: { ...previous, startedAt: Date.now() } };
  });
  const pauseTimer = () => save(current => {
    if (!current.timer?.startedAt) return current;
    const elapsedSeconds = current.timer.elapsedSeconds + Math.floor((Date.now() - current.timer.startedAt) / 1000);
    const log = current.studyByDate[todayKey] ?? { date: todayKey, completedIds: [], actualSeconds: 0, finished: false };
    return {
      ...current,
      timer: { ...current.timer, elapsedSeconds, startedAt: null },
      studyByDate: { ...current.studyByDate, [todayKey]: { ...log, actualSeconds: Math.max(log.actualSeconds, elapsedSeconds) } },
    };
  });
  const resetTimer = () => {
    if (!window.confirm("Reset today's study timer?")) return;
    save(current => ({ ...current, timer: { date: todayKey, elapsedSeconds: 0, startedAt: null } }));
  };
  const verifyQr = (value: string) => {
    if (value.trim() !== data.wake.qrValue) {
      setScanMessage("That QR code doesn't match. Try scanning the bathroom code again.");
      return;
    }
    const authenticatedAt = new Date().toISOString();
    save(current => ({
      ...current,
      wakeLogs: { ...current.wakeLogs, [todayKey]: { date: todayKey, scheduled: current.wake.time, authenticatedAt, success: true } },
    }));
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    setCameraActive(false);
    setScanMessage("You're up, Daeun! Authentication complete.");
    setSoundEnabled(false);
    window.setTimeout(() => { setShowQr(false); setScanMessage(""); }, 1400);
  };
  const scanWithCamera = async () => {
    setCameraError("");
    type BarcodeDetectorInstance = { detect: (video: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
    type BarcodeDetectorConstructor = new (options: { formats: string[] }) => BarcodeDetectorInstance;
    const BarcodeDetectorApi = (window as Window & { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
    if (!BarcodeDetectorApi) { setCameraError("Camera QR scanning isn't supported in this browser. Enter the code below instead."); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) videoRef.current.srcObject = stream;
      const detector = new BarcodeDetectorApi({ formats: ["qr_code"] });
      const scan = async () => {
        if (!videoRef.current || !streamRef.current) return;
        const codes = await detector.detect(videoRef.current);
        if (codes[0]?.rawValue === data.wake.qrValue) { verifyQr(codes[0].rawValue); return; }
        if (codes[0]) verifyQr(codes[0].rawValue);
        window.setTimeout(() => void scan(), 350);
      };
      void scan();
    } catch (error) {
      setCameraError(error instanceof Error ? error.message : "Unable to access the camera.");
    }
  };
  const setWakeTime = (time: string) => save(current => ({ ...current, wake: { ...current.wake, time } }));
  const toggleWakeDay = (day: number) => save(current => {
    const enabledDays = current.wake.enabledDays.includes(day) ? current.wake.enabledDays.filter(value => value !== day) : [...current.wake.enabledDays, day];
    return { ...current, wake: { ...current.wake, enabledDays } };
  });
  const requestNotifications = async () => {
    const notificationApi = Reflect.get(window, "Notification") as typeof Notification | undefined;
    if (!notificationApi) { window.alert("Notifications aren't supported in this browser."); return; }
    const permission = await notificationApi.requestPermission();
    if (permission !== "granted") window.alert("Notifications are blocked. You can enable them in your browser settings.");
  };
  const testAlarmSound = async () => {
    const audio = alarmAudioRef.current ?? new AudioContext();
    alarmAudioRef.current = audio;
    await audio.resume();
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = "sawtooth";
    oscillator.frequency.setValueAtTime(640, audio.currentTime);
    oscillator.frequency.linearRampToValueAtTime(1050, audio.currentTime + 0.6);
    oscillator.frequency.linearRampToValueAtTime(640, audio.currentTime + 1.2);
    gain.gain.setValueAtTime(0.06, audio.currentTime);
    oscillator.connect(gain); gain.connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + 1.25);
  };
  const setNav = (name: Page) => { setPage(name); setMobileMenu(false); };
  const nav = (
    <nav className="nav-list" aria-label="Main navigation">
      {navItems.map(({ name, icon: Icon }) => (
        <button key={name} onClick={() => setNav(name)} className={`nav-link ${page === name ? "active" : ""}`}>
          <Icon size={18} strokeWidth={1.8} /><span>{name}</span>{name === "READY" && remainingCount > 0 && <span className="nav-count">{remainingCount}</span>}
        </button>
      ))}
    </nav>
  );

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button className="brand" onClick={() => setNav("HOME")} aria-label="wadada home"><span className="brand-mark">w</span><span>wadada<span className="brand-dot">.</span></span></button>
        <div className="sidebar-label">YOUR SPACE</div>
        {nav}
        <div className="sidebar-bottom">
          <div className="sidebar-note"><Sparkles size={16} /><span>Small steps,<br />brighter days.</span></div>
          <div className="profile"><div className="avatar">D</div><div><strong>박다은</strong><small>My daily space</small></div><ChevronDown size={16} /></div>
        </div>
      </aside>
      <main className="main-area">
        <header className="mobile-header">
          <button className="brand" onClick={() => setNav("HOME")}><span className="brand-mark">w</span><span>wadada<span className="brand-dot">.</span></span></button>
          <button className="icon-button" aria-label="Toggle menu" onClick={() => setMobileMenu(!mobileMenu)}>{mobileMenu ? <X /> : <Menu />}</button>
          {mobileMenu && <div className="mobile-menu">{nav}</div>}
        </header>
        <div className="page-content">
          {page === "HOME" && <HomePage {...{ now, todayKey, weekday, displayName, data, supply, studyItems, studyLog, wakeLog, remainingCount, completeCount, setNav, timerRemaining }} />}
          {page === "WAKE UP" && <WakePage {...{ data, now, weekday, wakeLog, wakeDue, alarmRinging, soundEnabled, setSoundEnabled, setWakeTime, toggleWakeDay, setData, requestNotifications, testAlarmSound, requestQr: () => setShowQr(true) }} />}
          {page === "READY" && <ReadyPage {...{ now, weekday, supply, tomorrow, tomorrowItems, completeCount, remainingCount, toggleSupply, addSupply, editSupply, removeSupply, editingTemplate, setEditingTemplate, updateTemplate, templates: data.supplyTemplates }} />}
          {page === "NIGHT STUDY" && <StudyPage {...{ now, weekday, studyItems, studyLog, timer, timerElapsed, timerRemaining, plannedTotal, recommended, startTimer, pauseTimer, resetTimer, promptStudyItem, updateStudyItems, toggleStudy }} />}
          {page === "RECORD" && <RecordPage {...{ data, now }} />}
        </div>
      </main>
      {showQr && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) { setShowQr(false); setCameraError(""); setScanMessage(""); setCameraActive(false); streamRef.current?.getTracks().forEach(track => track.stop()); } }}>
        <div className="qr-modal">
          <button className="modal-close icon-button" onClick={() => { setShowQr(false); setCameraActive(false); streamRef.current?.getTracks().forEach(track => track.stop()); streamRef.current = null; }} aria-label="Close QR scanner"><X /></button>
          <div className="eyebrow">WAKE UP VERIFICATION</div><h2>Scan to start your day</h2>
          <p>Scan the QR code you placed in the bathroom to turn off your alarm.</p>
          <video ref={videoRef} className={`camera-view ${cameraActive ? "visible" : ""}`} autoPlay muted playsInline />
          <button className="button button-dark full-button" onClick={() => void scanWithCamera()}><QrCode size={17} /> Open camera scanner</button>
          <div className="or-divider">or enter the code manually</div>
          <div className="scan-entry"><input value={scanValue} onChange={event => setScanValue(event.target.value)} onKeyDown={event => { if (event.key === "Enter") verifyQr(scanValue); }} placeholder="Bathroom QR code" /><button className="button button-primary" onClick={() => verifyQr(scanValue)}>Verify</button></div>
          {(cameraError || scanMessage) && <div className={`scan-message ${scanMessage.includes("complete") ? "success-text" : ""}`}>{scanMessage || cameraError}</div>}
          <button className="text-button qr-settings" onClick={() => { const value = window.prompt("Set a new bathroom QR code", data.wake.qrValue); if (value?.trim()) setData(current => ({ ...current, wake: { ...current.wake, qrValue: value.trim() } })); }}>Change registered code</button>
        </div>
      </div>}
    </div>
  );
}

function PageHeader({ eyebrow, title, subtitle, right }: { eyebrow: string; title: string; subtitle?: string; right?: ReactNode }) {
  return <div className="page-header"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{right}</div>;
}

function HomePage(props: {
  now: Date; todayKey: string; weekday: number; displayName: string; data: AppData; supply: { items: string[]; checked: string[] };
  studyItems: StudyItem[]; studyLog: StudyLog; wakeLog?: WakeLog; remainingCount: number; completeCount: number;
  setNav: (page: Page) => void; timerRemaining: number;
}) {
  const { now, todayKey, weekday, displayName, data, supply, studyItems, studyLog, wakeLog, remainingCount, completeCount, setNav, timerRemaining } = props;
  return <>
    <div className="home-topline"><div className="eyebrow">{relativeDate(now)} <span className="topline-separator">/</span> {weekdays[weekday]}</div><div className="live-time"><span className="live-dot" />{now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}</div></div>
    <section className="welcome"><div><div className="eyebrow">YOUR DAY, YOUR PACE</div><h1>{displayName}, Daeun<span className="red-period">.</span></h1><p>One day at a time. You've got this.</p></div><div className="welcome-art"><div className="sun-halo"><div className="sun"><Coffee size={29} /></div></div><span className="art-sparkle sparkle-one">✦</span><span className="art-sparkle sparkle-two">✳</span></div></section>
    <div className="section-heading"><div><div className="eyebrow">YOUR DAILY RHYTHM</div><h2>Today's overview</h2></div><span className="today-badge">{weekdayNames[weekday]} <span>{now.getDate()}</span></span></div>
    <div className="overview-grid">
      <button className="overview-card wake-card" onClick={() => setNav("WAKE UP")}>
        <div className="card-top"><span className="card-icon wake-icon"><AlarmClock size={19} /></span><span className="card-arrow"><ArrowRight size={17} /></span></div>
        <div className="card-label">WAKE UP</div><div className="card-main">{formatClock(data.wake.time).hour}:{formatClock(data.wake.time).minute}<span className="am-label">{formatClock(data.wake.time).period}</span></div>
        <div className="card-foot"><span className={`status-dot ${wakeLog?.success ? "green" : ""}`} />{wakeLog?.success ? "Verified this morning" : data.wake.enabledDays.includes(weekday) ? wakeLog ? "Waiting for QR verification" : `Alarm set for ${data.wake.time}` : "Alarm is off today"}</div>
      </button>
      <button className="overview-card ready-card" onClick={() => setNav("READY")}>
        <div className="card-top"><span className="card-icon ready-icon"><ListChecks size={19} /></span><span className="card-arrow"><ArrowRight size={17} /></span></div>
        <div className="card-label">READY</div><div className="card-main">{completeCount}<span className="card-muted"> / {supply.items.length}</span></div>
        <div className="card-foot"><span className={`status-dot ${remainingCount === 0 ? "green" : ""}`} />{remainingCount ? `${remainingCount} item${remainingCount === 1 ? "" : "s"} left to pack` : "Everything is ready!"}</div>
        <div className="mini-progress"><span style={{ width: `${supply.items.length ? completeCount / supply.items.length * 100 : 100}%` }} /></div>
      </button>
      <button className="overview-card study-card" onClick={() => setNav("NIGHT STUDY")}>
        <div className="card-top"><span className="card-icon study-icon"><BookOpen size={19} /></span><span className="card-arrow"><ArrowRight size={17} /></span></div>
        <div className="card-label">NIGHT STUDY</div><div className="card-main">9<span className="clock-colon">:</span>00<span className="am-label">PM</span></div>
        <div className="card-foot"><span className="status-dot" />{studyItems.length ? `${studyLog.completedIds.length} of ${studyItems.length} tasks complete` : "No study planned today"}</div>
      </button>
    </div>
    <section className="home-lower">
      <div className="home-lower-card today-plan">
        <div className="lower-card-title"><div><div className="eyebrow">YOUR CHECK-IN</div><h3>Today at a glance</h3></div><button className="text-button" onClick={() => setNav("READY")}>View checklist <ArrowRight size={14} /></button></div>
        <div className="glance-row"><span className="glance-icon"><CheckCheck size={17} /></span><div><strong>Getting ready</strong><small>{remainingCount ? `${remainingCount} things left on your checklist` : "All packed and ready to go"}</small></div><span className="glance-value">{completeCount}/{supply.items.length}</span></div>
        <div className="glance-row"><span className="glance-icon lilac"><BookOpen size={17} /></span><div><strong>Tonight's focus</strong><small>{studyItems.length ? studyItems.map(item => item.title).join(" · ") : "Rest day — no study planned"}</small></div><span className="glance-value">{studyItems.length ? `${studyLog.completedIds.length}/${studyItems.length}` : "—"}</span></div>
      </div>
      <div className="home-lower-card focus-card">
        <div className="eyebrow">A LITTLE REMINDER</div><div className="focus-quote">“You don't have to be perfect. Just keep showing up.”</div>
        <div className="focus-footer"><span>YOUR STUDY SESSION</span><span><Clock3 size={14} /> 9:00 – 10:00 PM</span></div>
        <button className="button button-primary focus-button" onClick={() => setNav("NIGHT STUDY")}><Play size={15} fill="currentColor" />{timerRemaining < 3600 ? "Continue study session" : "Plan tonight's study"}<ArrowRight size={16} /></button>
      </div>
    </section>
    <div className="home-note"><Sparkles size={15} /><span>A fresh start, every day.</span><span className="note-date">{todayKey}</span></div>
  </>;
}

function WakePage(props: {
  data: AppData; now: Date; weekday: number; wakeLog?: WakeLog; wakeDue: boolean; alarmRinging: boolean;
  soundEnabled: boolean; setSoundEnabled: (value: boolean) => void; setWakeTime: (time: string) => void;
  toggleWakeDay: (day: number) => void; setData: Dispatch<SetStateAction<AppData>>;
  requestNotifications: () => void; testAlarmSound: () => Promise<void>; requestQr: () => void;
}) {
  const { data, now, weekday, wakeLog, wakeDue, alarmRinging, soundEnabled, setSoundEnabled, setWakeTime, toggleWakeDay, setData, requestNotifications, testAlarmSound, requestQr } = props;
  const authenticated = wakeLog?.success && wakeLog.authenticatedAt ? new Date(wakeLog.authenticatedAt) : null;
  const delayMinutes = authenticated && wakeLog ? Math.max(0, Math.round((authenticated.getTime() - new Date(`${wakeLog.date}T${wakeLog.scheduled}:00`).getTime()) / 60000)) : 0;
  return <>
    <PageHeader eyebrow="YOUR MORNING ROUTINE" title="WAKE UP" subtitle="A gentle nudge to get your day started." right={<span className="page-date">{relativeDate(now)} · {weekdays[weekday]}</span>} />
    {alarmRinging && <div className="alarm-banner"><div className="alarm-pulse"><Volume2 size={20} /></div><div><strong>WAKE UP, DAEUN!</strong><span>Go to the bathroom and scan the QR code.</span></div><button className="button button-light" onClick={() => { setSoundEnabled(true); requestQr(); }}>Scan QR code <QrCode size={16} /></button></div>}
    <div className="wake-layout">
      <section className="panel wake-setting-panel"><div className="panel-header"><div><div className="eyebrow">WEEKDAY ALARM</div><h2>Your wake-up call</h2></div><button className={`switch ${data.wake.enabledDays.includes(weekday) ? "on" : ""}`} onClick={() => toggleWakeDay(weekday)} aria-label={`${data.wake.enabledDays.includes(weekday) ? "Disable" : "Enable"} today's alarm`}><span /></button></div>
        <div className="wake-clock"><AlarmClock size={23} /><span>{formatClock(data.wake.time).hour}:{formatClock(data.wake.time).minute}</span><small>{formatClock(data.wake.time).period}</small></div>
        <label className="form-label" htmlFor="wake-time">Wake-up time</label><input id="wake-time" type="time" className="time-input" value={data.wake.time} onChange={event => setWakeTime(event.target.value)} />
        <div className="form-label repeat-label">REPEAT ON</div><div className="day-picker">{[1, 2, 3, 4, 5, 6, 0].map(day => { const label = weekdayNames[day]; return <button key={label} className={`day-chip ${data.wake.enabledDays.includes(day) ? "selected" : ""}`} onClick={() => toggleWakeDay(day)} aria-label={`${label} alarm`}>{label.slice(0, 1)}</button>; })}</div>
        <div className="alarm-preference"><span className="preference-icon"><Volume2 size={17} /></span><div><strong>Siren alarm</strong><small>Plays while wadada is open</small></div><button className="text-button" onClick={() => { if (soundEnabled) setSoundEnabled(false); else void testAlarmSound(); }}>{soundEnabled ? "Stop sound" : "Test sound"}</button></div>
        <button className="notification-link" onClick={requestNotifications}><Bell size={16} /><span>Enable browser notifications</span><ArrowRight size={14} /></button>
      </section>
      <section className="panel qr-panel"><div className="qr-top"><span className="qr-large-icon"><QrCode size={22} /></span><span className="tiny-tag"><ShieldCheck size={13} /> QR VERIFIED</span></div><div className="eyebrow">YOUR BATHROOM CHECK-IN</div><h2>Make it out of bed.</h2><p>Place this QR code by the bathroom sink. Scan it in the morning to turn off your alarm.</p>
        <div className="qr-code-wrap"><QRCodeSVG value={data.wake.qrValue} size={136} level="M" includeMargin /></div>
        <button className="button button-dark full-button" onClick={requestQr}><QrCode size={16} /> Scan bathroom QR</button>
        <button className="text-button qr-edit" onClick={() => { const value = window.prompt("Update your bathroom QR code", data.wake.qrValue); if (value?.trim()) setData(current => ({ ...current, wake: { ...current.wake, qrValue: value.trim() } })); }}><Edit2 size={13} /> Change registered code</button>
      </section>
      <section className="panel wake-record-panel"><div className="record-heading"><div><div className="eyebrow">TODAY'S CHECK-IN</div><h2>Morning record</h2></div><span className="record-date">{now.toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span></div>
        <div className="wake-record-row"><div className="timeline-dot scheduled" /><div><small>Scheduled time</small><strong>{wakeLog?.scheduled ?? data.wake.time}</strong></div><span className="record-time">{wakeLog?.scheduled ?? data.wake.time}</span></div>
        <div className="timeline-line" />
        <div className="wake-record-row"><div className={`timeline-dot ${authenticated ? "verified" : ""}`} /><div><small>QR verification</small><strong>{authenticated ? "You're up!" : wakeLog ? "Not checked in yet" : "Waiting for morning"}</strong></div><span className="record-time">{authenticated ? authenticated.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }) : "—"}</span></div>
        <div className={`wake-result ${authenticated ? "success" : ""}`}><span>{authenticated ? <Check size={16} /> : <Clock3 size={16} />}</span>{authenticated ? `Success${delayMinutes ? ` · ${delayMinutes} min late` : " · right on time"}` : wakeLog ? "Missed wake-up" : wakeDue ? "Your QR check-in is ready" : "Your check-in will appear here"}</div>
      </section>
    </div>
  </>;
}

function ReadyPage(props: {
  now: Date; weekday: number; supply: { items: string[]; checked: string[] }; tomorrow: Date; tomorrowItems: string[];
  completeCount: number; remainingCount: number; toggleSupply: (item: string) => void; addSupply: () => void;
  editSupply: (item: string) => void; removeSupply: (item: string) => void; editingTemplate: boolean;
  setEditingTemplate: (value: boolean) => void;   updateTemplate: (day: number, items: string[]) => void; templates: Record<number, string[]>;
}) {
  const { now, weekday, supply, tomorrow, tomorrowItems, completeCount, remainingCount, toggleSupply, addSupply, editSupply, removeSupply, editingTemplate, setEditingTemplate, updateTemplate, templates } = props;
  const progress = supply.items.length ? completeCount / supply.items.length * 100 : 100;
  return <>
    <PageHeader eyebrow="OUT THE DOOR, NO STRESS" title="READY" subtitle="Everything you need for the day, all in one place." right={<button className="button button-quiet" onClick={() => setEditingTemplate(!editingTemplate)}><Settings2 size={16} /> Edit weekly list</button>} />
    <section className="panel checklist-panel">
      <div className="checklist-top"><div><div className="eyebrow">TODAY'S CHECKLIST</div><h2>{weekdays[weekday]}, {relativeDate(now)}</h2></div><div className="check-count"><strong>{completeCount}</strong><span> / {supply.items.length} ready</span></div></div>
      <div className="check-progress"><span style={{ width: `${progress}%` }} /></div>
      <div className="checklist-items">{supply.items.length ? supply.items.map((item, index) => {
        const checked = supply.checked.includes(item);
        return <div className={`checklist-item ${checked ? "is-checked" : ""}`} key={`${item}-${index}`}>
          <button className="check-control" onClick={() => toggleSupply(item)} aria-label={`${checked ? "Uncheck" : "Check"} ${item}`}>{checked ? <Check size={15} /> : <span />}</button>
          <span className="item-index">{String(index + 1).padStart(2, "0")}</span><span className="item-name">{item}</span>
          <div className="item-actions"><button title="Edit item" onClick={() => editSupply(item)}><Edit2 size={14} /></button><button title="Remove item" onClick={() => removeSupply(item)}><Trash2 size={15} /></button></div>
        </div>;
      }) : <div className="empty-checklist"><div className="empty-icon"><Coffee size={22} /></div><strong>A clear day ahead.</strong><span>No items on your list today.</span></div>}</div>
      <button className="add-item-button" onClick={addSupply}><span><Plus size={16} /></span> Add an item</button>
      <div className={`checklist-message ${remainingCount === 0 ? "all-ready" : ""}`}><span>{remainingCount === 0 ? <CheckCheck size={18} /> : <ArrowDownRight size={17} />}</span>{remainingCount === 0 ? "Everything is ready!" : "Don't forget your remaining items!"}</div>
    </section>
    <section className="tomorrow-section"><div className="section-heading"><div><div className="eyebrow">A LITTLE HEAD START</div><h2>Tomorrow's bag</h2></div><span className="tomorrow-date">{weekdayNames[tomorrow.getDay()]} · {relativeDate(tomorrow)}</span></div>
      {tomorrowItems.length ? <div className="tomorrow-items">{tomorrowItems.map(item => <div key={item} className="tomorrow-item"><Circle size={16} /><span>{item}</span></div>)}</div> : <div className="tomorrow-empty"><Sparkles size={16} />Nothing to pack tomorrow. Enjoy the breathing room.</div>}
    </section>
    {editingTemplate && <section className="panel template-panel"><div className="template-head"><div><div className="eyebrow">MAKE IT YOURS</div><h3>Weekly checklist templates</h3></div><button className="icon-button" onClick={() => setEditingTemplate(false)} aria-label="Close weekly list editor"><X size={18} /></button></div>
      <p>Changes here will be used automatically on future dates.</p>
      <div className="template-days">{weekdayNames.slice(1).concat("SUN").map((label, index) => {
        const day = index < 6 ? index + 1 : 0;
        return <TemplateDay key={day} day={day} label={label} items={templates[day] ?? []} updateItems={items => updateTemplate(day, items)} />;
      })}</div>
    </section>}
  </>;
}

function TemplateDay({ day, label, items, updateItems }: { day: number; label: string; items: string[]; updateItems: (items: string[]) => void }) {
  return <div className="template-day"><div className="template-day-label">{label}</div><div className="template-input-row"><input value={items.join(", ")} onChange={event => updateItems(event.target.value.split(",").map(value => value.trim()).filter(Boolean))} placeholder="No items" /></div><small>Separate items with commas</small><span className="template-day-number">{day}</span></div>;
}

function StudyPage(props: {
  now: Date; weekday: number; studyItems: StudyItem[]; studyLog: StudyLog; timer: TimerState | null;
  timerElapsed: number; timerRemaining: number; plannedTotal: number;
  recommended: (StudyItem & { recommendedMinutes: number })[]; startTimer: () => void; pauseTimer: () => void;
  resetTimer: () => void; promptStudyItem: (existing?: StudyItem) => void;
  updateStudyItems: (day: number, items: StudyItem[]) => void; toggleStudy: (id: string) => void;
}) {
  const { now, weekday, studyItems, studyLog, timer, timerElapsed, timerRemaining, plannedTotal, recommended, startTimer, pauseTimer, resetTimer, promptStudyItem, updateStudyItems, toggleStudy } = props;
  const percent = timer ? Math.min(100, timerElapsed / 3600 * 100) : 0;
  return <>
    <PageHeader eyebrow="A LITTLE FOCUS GOES A LONG WAY" title="NIGHT STUDY" subtitle={studyItems.length ? "Make space for the things you want to learn." : "No study schedule today. Add a task if you would like to study."} right={<span className="page-date"><Clock3 size={15} /> {relativeDate(now)} · {weekday >= 1 && weekday <= 5 ? "9–10 PM" : "No set time"}</span>} />
    <div className="study-layout">
      <section className="panel timer-panel"><div className="timer-panel-header"><div><div className="eyebrow">TONIGHT'S FOCUS</div><h2>Your study hour</h2></div><span className="timer-tag"><span className={timer?.startedAt ? "live-dot" : ""} />{timer?.startedAt ? "IN SESSION" : "60 MINUTES"}</span></div>
        <div className="timer-display"><svg className="timer-ring" viewBox="0 0 220 220"><circle className="timer-track" cx="110" cy="110" r="96" /><circle className="timer-progress" cx="110" cy="110" r="96" style={{ strokeDashoffset: `${603 * (1 - percent / 100)}` }} /></svg><div className="timer-value"><span>{formatDuration(timerRemaining)}</span><small>{timer?.startedAt ? "TIME TO FOCUS" : timerElapsed ? "SESSION PAUSED" : "READY WHEN YOU ARE"}</small></div></div>
        <div className="timer-controls">{timer?.startedAt ? <button className="button button-dark" onClick={pauseTimer}><Pause size={16} fill="currentColor" /> Pause session</button> : <button className="button button-primary" onClick={startTimer}><Play size={16} fill="currentColor" /> {timerElapsed ? "Resume session" : "Start studying"}</button>}<button className="icon-button timer-reset" onClick={resetTimer} title="Reset timer"><RotateCcw size={17} /></button></div>
        <div className="timer-meta"><span><Clock3 size={15} /> {formatDuration(timerElapsed)} studied</span><span>{Math.round(percent)}% complete</span></div>
      </section>
      <section className="panel study-list-panel"><div className="study-list-head"><div><div className="eyebrow">TONIGHT'S PLAN</div><h2>Study list</h2></div><button className="icon-button add-study" onClick={() => promptStudyItem()} title="Add study item"><Plus size={19} /></button></div>
        <div className="study-plan-summary"><span>{studyItems.length} task{studyItems.length === 1 ? "" : "s"}</span><span className={plannedTotal > 60 ? "over-plan" : ""}>{plannedTotal} min planned {plannedTotal > 60 && <span title="Plan exceeds your 60-minute study hour">· over 60 min</span>}</span></div>
        <div className="study-list">{studyItems.length ? studyItems.map(item => {
          const isComplete = studyLog.completedIds.includes(item.id);
          return <div className={`study-item ${isComplete ? "completed" : ""}`} key={item.id}>
            <button className="study-check" onClick={() => toggleStudy(item.id)}>{isComplete ? <Check size={14} /> : null}</button>
            <div className="study-item-copy"><strong>{item.title}</strong><small>{item.subject || "Study"}{item.dueDate ? ` · Due ${relativeDate(new Date(`${item.dueDate}T00:00:00`))}` : ""}</small></div>
            <span className="study-minutes">{item.minutes}<small>min</small></span>
            <div className="study-item-actions"><button title="Edit study item" onClick={() => promptStudyItem(item)}><Edit2 size={13} /></button><button title="Delete study item" onClick={() => updateStudyItems(weekday, studyItems.filter(value => value.id !== item.id))}><Trash2 size={14} /></button></div>
          </div>;
        }) : <div className="empty-study"><BookOpen size={21} /><span>No study plan today. Enjoy your evening.</span></div>}</div>
        <button className="add-study-row" onClick={() => promptStudyItem()}><Plus size={15} /> Add a study task</button>
      </section>
    </div>
    <section className="panel recommendation-panel"><div className="recommendation-title"><span className="recommend-icon"><Sparkles size={18} /></span><div><div className="eyebrow">A SIMPLE, SMART PLAN</div><h2>Your 60-minute recommendation</h2></div><span className="rules-badge">RULE-BASED</span></div>
      {plannedTotal > 60 && <div className="study-warning"><Bell size={15} /> Your plan is {plannedTotal - 60} minutes over your study hour. Prioritize a task or shorten estimated times.</div>}
      {recommended.length ? <div className="recommendation-rows">{recommended.map(item => <div className="recommend-row" key={item.id}><span className={`priority-mark priority-${item.priority}`} /><span className="recommend-name">{item.title}<small>{item.subject || "Study"}{item.dueDate ? ` · Due ${relativeDate(new Date(`${item.dueDate}T00:00:00`))}` : ""}</small></span><div className="recommend-track"><span style={{ width: `${item.recommendedMinutes / 60 * 100}%` }} /></div><strong>{item.recommendedMinutes}<small> min</small></strong></div>)}</div> : <div className="recommend-empty">Add a study task and we'll shape a plan around your priorities and deadlines.</div>}
      <div className="recommend-note"><Sparkles size={13} /> Prioritizes importance and upcoming deadlines, then fits tasks into 60 minutes.</div>
    </section>
    <div className="study-footer-note"><Flame size={15} />You've got this. One focused session is enough.</div>
  </>;
}

function RecordPage({ data, now }: { data: AppData; now: Date }) {
  const startOfWeek = new Date(now);
  startOfWeek.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  startOfWeek.setHours(0, 0, 0, 0);
  const days = Array.from({ length: 7 }, (_, index) => { const date = new Date(startOfWeek); date.setDate(startOfWeek.getDate() + index); return date; });
  const wakeLogs = days.map(date => data.wakeLogs[dateKey(date)]).filter((log): log is WakeLog => Boolean(log));
  const successes = wakeLogs.filter(log => log.success);
  const wakeRate = wakeLogs.length ? Math.round(successes.length / wakeLogs.length * 100) : 0;
  const averageMinutes = successes.length ? Math.round(successes.reduce((sum, log) => sum + new Date(log.authenticatedAt!).getHours() * 60 + new Date(log.authenticatedAt!).getMinutes(), 0) / successes.length) : 0;
  const studyLogs = days.map(date => data.studyByDate[dateKey(date)]).filter((log): log is StudyLog => Boolean(log));
  const weeklyStudySeconds = studyLogs.reduce((sum, log) => sum + log.actualSeconds, 0);
  const completedTasks = studyLogs.reduce((sum, log) => sum + log.completedIds.length, 0);
  const wakeHistory = Object.values(data.wakeLogs).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
  const studyHistory = Object.values(data.studyByDate).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 10);
  return <>
    <PageHeader eyebrow="LOOK HOW FAR YOU'VE COME" title="RECORD" subtitle="Your little wins, one day at a time." right={<span className="page-date">{relativeDate(startOfWeek)} – {relativeDate(days[6])}</span>} />
    <div className="stats-grid">
      <div className="panel stat-card"><div className="stat-top"><span className="stat-icon coral"><AlarmClock size={18} /></span><span className="stat-trend"><TrendingUp size={14} /> THIS WEEK</span></div><div className="stat-number">{wakeRate}<small>%</small></div><div className="stat-label">Wake-up success rate</div><div className="stat-caption">{successes.length} successful · {Math.max(0, wakeLogs.length - successes.length)} missed</div></div>
      <div className="panel stat-card"><div className="stat-top"><span className="stat-icon purple"><Clock3 size={18} /></span><span className="stat-trend">THIS WEEK</span></div><div className="stat-number">{Math.floor(weeklyStudySeconds / 3600)}<small>h</small> {Math.floor(weeklyStudySeconds % 3600 / 60)}<small>m</small></div><div className="stat-label">Study time</div><div className="stat-caption">{completedTasks} tasks completed</div></div>
      <div className="panel stat-card"><div className="stat-top"><span className="stat-icon mint"><Flame size={18} /></span><span className="stat-trend">YOUR AVERAGE</span></div><div className="stat-number">{averageMinutes ? `${String(Math.floor(averageMinutes / 60)).padStart(2, "0")}:${String(averageMinutes % 60).padStart(2, "0")}` : "—"}</div><div className="stat-label">Verified wake-up time</div><div className="stat-caption">{successes.length ? "You're building a rhythm" : "Your first check-in is waiting"}</div></div>
    </div>
    <section className="panel weekly-panel"><div className="weekly-head"><div><div className="eyebrow">YOUR WEEK, AT A GLANCE</div><h2>Consistency looks good on you.</h2></div><span className="week-range">{relativeDate(startOfWeek)} – {relativeDate(days[6])}</span></div>
      <div className="week-bars">{days.map(date => {
        const dayKey = dateKey(date);
        const wake = data.wakeLogs[dayKey];
        const study = data.studyByDate[dayKey];
        const height = study ? Math.min(100, study.actualSeconds / 3600 * 100) : 4;
        return <div className="week-day" key={dayKey}><div className="bar-stack"><span className={`wake-mini-bar ${wake?.success ? "good" : wake ? "missed" : ""}`} /><div className="study-bar-track"><span style={{ height: `${height}%` }} /></div></div><small>{weekdayNames[date.getDay()]}</small><span className="week-day-date">{date.getDate()}</span></div>;
      })}</div><div className="chart-legend"><span><i className="legend-wake" /> Wake-up check-in</span><span><i className="legend-study" /> Study time</span></div>
    </section>
    <div className="history-grid">
      <section className="panel history-panel"><div className="history-head"><div><div className="eyebrow">MORNING ROUTINE</div><h2>Wake-up history</h2></div><AlarmClock size={18} /></div>
        {wakeHistory.length ? wakeHistory.map(log => <div className="history-row" key={log.date}><span className={`history-status ${log.success ? "success" : "missed"}`}>{log.success ? <Check size={13} /> : <X size={13} />}</span><div><strong>{new Date(`${log.date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</strong><small>Planned {log.scheduled}</small></div><span className="history-result">{log.success && log.authenticatedAt ? new Date(log.authenticatedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" }) : "Missed"}</span></div>) : <div className="history-empty">Your wake-up check-ins will appear here.</div>}
      </section>
      <section className="panel history-panel"><div className="history-head"><div><div className="eyebrow">NIGHT STUDY</div><h2>Study history</h2></div><BookOpen size={18} /></div>
        {studyHistory.length ? studyHistory.map(log => <div className="history-row" key={log.date}><span className={`history-status ${log.finished || log.completedIds.length ? "success" : "missed"}`}>{log.finished ? <Check size={13} /> : <Clock3 size={13} />}</span><div><strong>{new Date(`${log.date}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}</strong><small>{log.completedIds.length} task{log.completedIds.length === 1 ? "" : "s"} complete</small></div><span className="history-result">{Math.floor(log.actualSeconds / 60)} min</span></div>) : <div className="history-empty">Your study sessions will appear here.</div>}
      </section>
    </div>
  </>;
}
