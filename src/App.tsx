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
const weekdays = ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"];
const weekdayNames = ["일", "월", "화", "수", "목", "금", "토"];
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
const relativeDate = (date: Date) => date.toLocaleDateString("ko-KR", { month: "long", day: "numeric" });
const formatClock = (time: string) => {
  const [hours, minutes] = time.split(":").map(Number);
  return { hour: String(hours % 12 || 12), minute: String(minutes).padStart(2, "0"), period: hours >= 12 ? "오후" : "오전" };
};

type Page = "HOME" | "WAKE UP" | "READY" | "NIGHT STUDY" | "RECORD";
const navItems: { name: Page; icon: LucideIcon }[] = [
  { name: "HOME", icon: Home }, { name: "WAKE UP", icon: AlarmClock },
  { name: "READY", icon: ListChecks }, { name: "NIGHT STUDY", icon: BookOpen },
  { name: "RECORD", icon: TrendingUp },
];
const pageLabels: Record<Page, string> = {
  HOME: "홈", "WAKE UP": "기상", READY: "준비물", "NIGHT STUDY": "저녁 공부", RECORD: "기록",
};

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
  const displayName = now.getHours() < 12 ? "좋은 아침이에요" : now.getHours() < 18 ? "반가워요" : "좋은 저녁이에요";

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
    const notification = new Notification("다은아, 일어나!", { body: "화장실로 가서 QR 코드를 스캔해 주세요." });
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
    const value = window.prompt("오늘 준비물에 추가할 항목을 입력하세요");
    if (value?.trim()) setSupplyItems([...supply.items, value.trim()]);
  };
  const editSupply = (item: string) => {
    const value = window.prompt("준비물 이름 수정", item);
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
    const title = window.prompt("공부 항목", existing?.title ?? "");
    if (!title?.trim()) return;
    const subject = window.prompt("과목", existing?.subject ?? "");
    if (subject === null) return;
    const minutesInput = window.prompt("예상 소요 시간(분)", String(existing?.minutes ?? 20));
    if (minutesInput === null) return;
    const minutes = Number(minutesInput);
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 600) { window.alert("1분부터 600분 사이로 입력해 주세요."); return; }
    const priorityInput = window.prompt("중요도 (1 낮음, 2 보통, 3 높음)", String(existing?.priority ?? 2));
    if (priorityInput === null) return;
    const priority = Number(priorityInput);
    if (![1, 2, 3].includes(priority)) { window.alert("중요도는 1, 2, 3 중에서 선택해 주세요."); return; }
    const dueDate = window.prompt("마감일 (YYYY-MM-DD, 선택 사항)", existing?.dueDate ?? "");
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
    if (!window.confirm("오늘 공부 타이머를 초기화할까요?")) return;
    save(current => ({ ...current, timer: { date: todayKey, elapsedSeconds: 0, startedAt: null } }));
  };
  const verifyQr = (value: string) => {
    if (value.trim() !== data.wake.qrValue) {
      setScanMessage("등록된 QR 코드와 달라요. 화장실에 있는 코드를 다시 스캔해 주세요.");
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
    setScanMessage("다은아, 일어났구나! 기상 인증이 완료됐어요.");
    setSoundEnabled(false);
    window.setTimeout(() => { setShowQr(false); setScanMessage(""); }, 1400);
  };
  const scanWithCamera = async () => {
    setCameraError("");
    type BarcodeDetectorInstance = { detect: (video: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
    type BarcodeDetectorConstructor = new (options: { formats: string[] }) => BarcodeDetectorInstance;
    const BarcodeDetectorApi = (window as Window & { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
    if (!BarcodeDetectorApi) { setCameraError("이 브라우저에서는 카메라 QR 스캔을 지원하지 않아요. 아래에 코드를 직접 입력해 주세요."); return; }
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
      setCameraError(error instanceof Error ? error.message : "카메라에 접근할 수 없어요.");
    }
  };
  const setWakeTime = (time: string) => save(current => ({ ...current, wake: { ...current.wake, time } }));
  const toggleWakeDay = (day: number) => save(current => {
    const enabledDays = current.wake.enabledDays.includes(day) ? current.wake.enabledDays.filter(value => value !== day) : [...current.wake.enabledDays, day];
    return { ...current, wake: { ...current.wake, enabledDays } };
  });
  const requestNotifications = async () => {
    const notificationApi = Reflect.get(window, "Notification") as typeof Notification | undefined;
    if (!notificationApi) { window.alert("이 브라우저에서는 알림을 지원하지 않아요."); return; }
    const permission = await notificationApi.requestPermission();
    if (permission !== "granted") window.alert("알림이 차단되어 있어요. 브라우저 설정에서 알림을 허용해 주세요.");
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
    <nav className="nav-list" aria-label="주요 메뉴">
      {navItems.map(({ name, icon: Icon }) => (
        <button key={name} onClick={() => setNav(name)} className={`nav-link ${page === name ? "active" : ""}`}>
          <Icon size={18} strokeWidth={1.8} /><span>{pageLabels[name]}</span>{name === "READY" && remainingCount > 0 && <span className="nav-count">{remainingCount}</span>}
        </button>
      ))}
    </nav>
  );

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <button className="brand" onClick={() => setNav("HOME")} aria-label="와다다 홈"><span className="brand-mark">w</span><span>wadada<span className="brand-dot">.</span></span></button>
        <div className="sidebar-label">나만의 공간</div>
        {nav}
        <div className="sidebar-bottom">
          <div className="sidebar-note"><Sparkles size={16} /><span>작은 한 걸음이<br />더 좋은 하루를 만들어요.</span></div>
          <div className="profile"><div className="avatar">다</div><div><strong>박다은</strong><small>나만의 하루</small></div><ChevronDown size={16} /></div>
        </div>
      </aside>
      <main className="main-area">
        <header className="mobile-header">
          <button className="brand" onClick={() => setNav("HOME")}><span className="brand-mark">w</span><span>wadada<span className="brand-dot">.</span></span></button>
          <button className="icon-button" aria-label="메뉴 열기" onClick={() => setMobileMenu(!mobileMenu)}>{mobileMenu ? <X /> : <Menu />}</button>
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
          <button className="modal-close icon-button" onClick={() => { setShowQr(false); setCameraActive(false); streamRef.current?.getTracks().forEach(track => track.stop()); streamRef.current = null; }} aria-label="QR 스캐너 닫기"><X /></button>
          <div className="eyebrow">기상 인증</div><h2>QR 코드를 스캔하고 하루를 시작해요</h2>
          <p>화장실에 붙여 둔 QR 코드를 스캔하면 알람이 꺼져요.</p>
          <video ref={videoRef} className={`camera-view ${cameraActive ? "visible" : ""}`} autoPlay muted playsInline />
          <button className="button button-dark full-button" onClick={() => void scanWithCamera()}><QrCode size={17} /> 카메라로 QR 스캔</button>
          <div className="or-divider">또는 코드를 직접 입력해 주세요</div>
          <div className="scan-entry"><input value={scanValue} onChange={event => setScanValue(event.target.value)} onKeyDown={event => { if (event.key === "Enter") verifyQr(scanValue); }} placeholder="화장실 QR 코드" /><button className="button button-primary" onClick={() => verifyQr(scanValue)}>인증하기</button></div>
          {(cameraError || scanMessage) && <div className={`scan-message ${scanMessage.includes("완료") ? "success-text" : ""}`}>{scanMessage || cameraError}</div>}
          <button className="text-button qr-settings" onClick={() => { const value = window.prompt("새 화장실 QR 코드를 입력하세요", data.wake.qrValue); if (value?.trim()) setData(current => ({ ...current, wake: { ...current.wake, qrValue: value.trim() } })); }}>등록 코드 변경</button>
        </div>
      </div>}
    </div>
  );
}

function PageHeader({ eyebrow, title, subtitle, right }: { eyebrow: string; title: string; subtitle?: string; right?: ReactNode }) {
  return <div className="page-header"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{right}</div>;
}

function MascotIllustration() {
  return (
    <div className="welcome-mascot">
      <svg viewBox="0 0 310 235" role="img" aria-label="책을 읽는 귀여운 강아지 마스코트">
        <ellipse cx="166" cy="210" rx="111" ry="13" fill="#e9d8ca" opacity=".55" />
        <path d="M56 143c0-47 41-84 91-84h44c33 0 57 23 57 54v66H88c-18 0-32-15-32-36Z" fill="#f3d9b8" />
        <path d="M78 83C59 61 48 32 61 22c18-14 48 19 58 45Z" fill="#ad7555" />
        <path d="M203 74c10-28 33-54 48-46 17 9 2 43-14 64Z" fill="#c18a65" />
        <path d="M80 89c13-23 37-39 65-39h32c31 0 55 21 55 49v24c0 34-28 59-62 59h-42c-34 0-61-27-61-60 0-12 5-24 13-33Z" fill="#fff1d9" />
        <path d="M105 113c5-7 14-7 19 0" fill="none" stroke="#48392f" strokeWidth="4" strokeLinecap="round" />
        <path d="M177 113c5-7 14-7 19 0" fill="none" stroke="#48392f" strokeWidth="4" strokeLinecap="round" />
        <ellipse cx="151" cy="132" rx="7" ry="5" fill="#544137" />
        <path d="M151 137c-2 8-11 11-17 5m17-5c2 8 11 11 17 5" fill="none" stroke="#80614b" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="115" cy="133" r="7" fill="#edaa92" opacity=".65" />
        <circle cx="187" cy="133" r="7" fill="#edaa92" opacity=".65" />
        <path d="M105 169c17 11 44 14 68 4l16 31H94Z" fill="#df665b" />
        <path d="M103 194h85l-8 12h-68Z" fill="#fffaf4" />
        <path d="M104 180c-18 8-34 5-46-5" fill="none" stroke="#fff1d9" strokeWidth="13" strokeLinecap="round" />
        <path d="M183 187c13 4 25 0 35-8" fill="none" stroke="#fff1d9" strokeWidth="13" strokeLinecap="round" />
        <path d="M218 53c16 5 26 18 27 34" fill="none" stroke="#d7a773" strokeWidth="3" strokeLinecap="round" />
        <path d="m193 167 43-7 12 32-43 8Z" fill="#6e9f8c" />
        <path d="m197 169 17-3 10 28-17 3Zm19-3 17-3 10 28-17 3Z" fill="#fff8e9" />
        <path d="m216 166 10 28" stroke="#d7c6a9" strokeWidth="1.5" />
        <path d="m75 60 6 8 9-2-5 8 4 8-9-3-7 6v-9l-7-5 9-2Z" fill="#e9ad58" />
        <path d="m254 112 4 6 7 1-5 5 1 7-7-3-6 4 1-7-5-5 7-1Z" fill="#8bbba2" />
        <circle cx="47" cy="123" r="3" fill="#e9ad58" /><circle cx="272" cy="67" r="4" fill="#e9ad58" />
      </svg>
    </div>
  );
}

function HomePage(props: {
  now: Date; todayKey: string; weekday: number; displayName: string; data: AppData; supply: { items: string[]; checked: string[] };
  studyItems: StudyItem[]; studyLog: StudyLog; wakeLog?: WakeLog; remainingCount: number; completeCount: number;
  setNav: (page: Page) => void; timerRemaining: number;
}) {
  const { now, todayKey, weekday, displayName, data, supply, studyItems, studyLog, wakeLog, remainingCount, completeCount, setNav, timerRemaining } = props;
  return <>
    <div className="home-topline"><div className="eyebrow">{relativeDate(now)} <span className="topline-separator">·</span> {weekdays[weekday]}</div><div className="live-time"><span className="live-dot" />{now.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}</div></div>
    <section className="welcome"><div className="welcome-copy"><div className="eyebrow">오늘도 다은이답게</div><h1>{displayName}, 다은<span className="red-period">.</span></h1><p>하루씩 차근차근, 오늘도 잘 해낼 거예요.</p></div><MascotIllustration /></section>
    <div className="section-heading"><div><div className="eyebrow">오늘의 생활 리듬</div><h2>오늘 한눈에 보기</h2></div><span className="today-badge">{weekdayNames[weekday]}요일 <span>{now.getDate()}</span></span></div>
    <div className="overview-grid">
      <button className="overview-card wake-card" onClick={() => setNav("WAKE UP")}>
        <div className="card-top"><span className="card-icon wake-icon"><AlarmClock size={19} /></span><span className="card-arrow"><ArrowRight size={17} /></span></div>
        <div className="card-label">기상 알람</div><div className="card-main">{formatClock(data.wake.time).period} {formatClock(data.wake.time).hour}:{formatClock(data.wake.time).minute}</div>
        <div className="card-foot"><span className={`status-dot ${wakeLog?.success ? "green" : ""}`} />{wakeLog?.success ? "오늘 아침 인증 완료" : data.wake.enabledDays.includes(weekday) ? wakeLog ? "QR 인증을 기다리고 있어요" : `${data.wake.time} 알람 예정` : "오늘은 알람이 꺼져 있어요"}</div>
      </button>
      <button className="overview-card ready-card" onClick={() => setNav("READY")}>
        <div className="card-top"><span className="card-icon ready-icon"><ListChecks size={19} /></span><span className="card-arrow"><ArrowRight size={17} /></span></div>
        <div className="card-label">준비물</div><div className="card-main">{completeCount}<span className="card-muted"> / {supply.items.length}</span></div>
        <div className="card-foot"><span className={`status-dot ${remainingCount === 0 ? "green" : ""}`} />{remainingCount ? `${remainingCount}개 더 챙겨야 해요` : "모든 준비가 끝났어요!"}</div>
        <div className="mini-progress"><span style={{ width: `${supply.items.length ? completeCount / supply.items.length * 100 : 100}%` }} /></div>
      </button>
      <button className="overview-card study-card" onClick={() => setNav("NIGHT STUDY")}>
        <div className="card-top"><span className="card-icon study-icon"><BookOpen size={19} /></span><span className="card-arrow"><ArrowRight size={17} /></span></div>
        <div className="card-label">저녁 공부</div><div className="card-main">오후 9<span className="clock-colon">:</span>00</div>
        <div className="card-foot"><span className="status-dot" />{studyItems.length ? `${studyItems.length}개 중 ${studyLog.completedIds.length}개 완료` : "오늘은 공부 일정이 없어요"}</div>
      </button>
    </div>
    <section className="home-lower">
      <div className="home-lower-card today-plan">
        <div className="lower-card-title"><div><div className="eyebrow">오늘의 체크인</div><h3>오늘의 한눈에 보기</h3></div><button className="text-button" onClick={() => setNav("READY")}>준비물 보기 <ArrowRight size={14} /></button></div>
        <div className="glance-row"><span className="glance-icon"><CheckCheck size={17} /></span><div><strong>등교 준비</strong><small>{remainingCount ? `준비물 ${remainingCount}개가 남았어요` : "모두 가방에 챙겼어요"}</small></div><span className="glance-value">{completeCount}/{supply.items.length}</span></div>
        <div className="glance-row"><span className="glance-icon lilac"><BookOpen size={17} /></span><div><strong>오늘 밤 공부</strong><small>{studyItems.length ? studyItems.map(item => item.title).join(" · ") : "오늘은 푹 쉬어도 좋아요"}</small></div><span className="glance-value">{studyItems.length ? `${studyLog.completedIds.length}/${studyItems.length}` : "—"}</span></div>
      </div>
      <div className="home-lower-card focus-card">
        <div className="eyebrow">다은이를 위한 한마디</div><div className="focus-quote">“완벽하지 않아도 괜찮아. 계속 해나가는 게 중요해.”</div>
        <div className="focus-footer"><span>오늘의 공부 시간</span><span><Clock3 size={14} /> 오후 9시 – 10시</span></div>
        <button className="button button-primary focus-button" onClick={() => setNav("NIGHT STUDY")}><Play size={15} fill="currentColor" />{timerRemaining < 3600 ? "공부 이어하기" : "오늘 공부 계획 보기"}<ArrowRight size={16} /></button>
      </div>
    </section>
    <div className="home-note"><Sparkles size={15} /><span>매일 새로운 시작, 다은이의 속도로.</span><span className="note-date">{todayKey}</span></div>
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
    <PageHeader eyebrow="나의 아침 루틴" title="기상" subtitle="상쾌하게 하루를 시작할 수 있도록 도와줄게요." right={<span className="page-date">{relativeDate(now)} · {weekdays[weekday]}</span>} />
    {alarmRinging && <div className="alarm-banner"><div className="alarm-pulse"><Volume2 size={20} /></div><div><strong>다은아, 일어나!</strong><span>화장실로 가서 QR 코드를 스캔해 주세요.</span></div><button className="button button-light" onClick={() => { setSoundEnabled(true); requestQr(); }}>QR 스캔하기 <QrCode size={16} /></button></div>}
    <div className="wake-layout">
      <section className="panel wake-setting-panel"><div className="panel-header"><div><div className="eyebrow">요일별 알람</div><h2>기상 알람 설정</h2></div><button className={`switch ${data.wake.enabledDays.includes(weekday) ? "on" : ""}`} onClick={() => toggleWakeDay(weekday)} aria-label={`오늘 알람 ${data.wake.enabledDays.includes(weekday) ? "끄기" : "켜기"}`}><span /></button></div>
        <div className="wake-clock"><AlarmClock size={23} /><span>{formatClock(data.wake.time).hour}:{formatClock(data.wake.time).minute}</span><small>{formatClock(data.wake.time).period}</small></div>
        <label className="form-label" htmlFor="wake-time">기상 시간</label><input id="wake-time" type="time" className="time-input" value={data.wake.time} onChange={event => setWakeTime(event.target.value)} />
        <div className="form-label repeat-label">알람 반복 요일</div><div className="day-picker">{[1, 2, 3, 4, 5, 6, 0].map(day => { const label = weekdayNames[day]; return <button key={label} className={`day-chip ${data.wake.enabledDays.includes(day) ? "selected" : ""}`} onClick={() => toggleWakeDay(day)} aria-label={`${label}요일 알람`}>{label}</button>; })}</div>
        <div className="alarm-preference"><span className="preference-icon"><Volume2 size={17} /></span><div><strong>사이렌 알람</strong><small>와다다가 열려 있을 때 울려요</small></div><button className="text-button" onClick={() => { if (soundEnabled) setSoundEnabled(false); else void testAlarmSound(); }}>{soundEnabled ? "소리 끄기" : "소리 테스트"}</button></div>
        <button className="notification-link" onClick={requestNotifications}><Bell size={16} /><span>브라우저 알림 켜기</span><ArrowRight size={14} /></button>
      </section>
      <section className="panel qr-panel"><div className="qr-top"><span className="qr-large-icon"><QrCode size={22} /></span><span className="tiny-tag"><ShieldCheck size={13} /> QR 인증</span></div><div className="eyebrow">화장실 기상 인증</div><h2>QR 코드를 스캔해요.</h2><p>이 QR 코드를 출력해 화장실 세면대 근처에 붙여 두세요. 아침에 스캔하면 알람이 꺼져요.</p>
        <div className="qr-code-wrap"><QRCodeSVG value={data.wake.qrValue} size={136} level="M" includeMargin /></div>
        <button className="button button-dark full-button" onClick={requestQr}><QrCode size={16} /> 화장실 QR 스캔하기</button>
        <button className="text-button qr-edit" onClick={() => { const value = window.prompt("새 화장실 QR 코드를 입력하세요", data.wake.qrValue); if (value?.trim()) setData(current => ({ ...current, wake: { ...current.wake, qrValue: value.trim() } })); }}><Edit2 size={13} /> 등록 코드 변경</button>
      </section>
      <section className="panel wake-record-panel"><div className="record-heading"><div><div className="eyebrow">오늘의 기상 인증</div><h2>아침 기상 기록</h2></div><span className="record-date">{now.toLocaleDateString("ko-KR", { month: "short", day: "numeric" })}</span></div>
        <div className="wake-record-row"><div className="timeline-dot scheduled" /><div><small>예정 기상 시간</small><strong>{wakeLog?.scheduled ?? data.wake.time}</strong></div><span className="record-time">{wakeLog?.scheduled ?? data.wake.time}</span></div>
        <div className="timeline-line" />
        <div className="wake-record-row"><div className={`timeline-dot ${authenticated ? "verified" : ""}`} /><div><small>QR 인증 시간</small><strong>{authenticated ? "기상 인증 완료" : wakeLog ? "아직 인증 전이에요" : "아침에 기록될 예정이에요"}</strong></div><span className="record-time">{authenticated ? authenticated.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }) : "—"}</span></div>
        <div className={`wake-result ${authenticated ? "success" : ""}`}><span>{authenticated ? <Check size={16} /> : <Clock3 size={16} />}</span>{authenticated ? `기상 성공${delayMinutes ? ` · ${delayMinutes}분 늦음` : " · 정시에 일어났어요"}` : wakeLog ? "기상 인증을 놓쳤어요" : wakeDue ? "QR 인증을 진행해 주세요" : "인증 결과가 여기에 표시돼요"}</div>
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
    <PageHeader eyebrow="빠뜨리는 것 없이 든든하게" title="준비물" subtitle="오늘 필요한 준비물을 하나씩 확인해요." right={<button className="button button-quiet" onClick={() => setEditingTemplate(!editingTemplate)}><Settings2 size={16} /> 요일별 목록 편집</button>} />
    <section className="panel checklist-panel">
      <div className="checklist-top"><div><div className="eyebrow">오늘의 준비물</div><h2>{weekdays[weekday]}, {relativeDate(now)}</h2></div><div className="check-count"><strong>{completeCount}</strong><span> / {supply.items.length}개 완료</span></div></div>
      <div className="check-progress"><span style={{ width: `${progress}%` }} /></div>
      <div className="checklist-items">{supply.items.length ? supply.items.map((item, index) => {
        const checked = supply.checked.includes(item);
        return <div className={`checklist-item ${checked ? "is-checked" : ""}`} key={`${item}-${index}`}>
          <button className="check-control" onClick={() => toggleSupply(item)} aria-label={`${item} ${checked ? "완료 취소" : "완료"}`}>{checked ? <Check size={15} /> : <span />}</button>
          <span className="item-index">{String(index + 1).padStart(2, "0")}</span><span className="item-name">{item}</span>
          <div className="item-actions"><button title="항목 수정" onClick={() => editSupply(item)}><Edit2 size={14} /></button><button title="항목 삭제" onClick={() => removeSupply(item)}><Trash2 size={15} /></button></div>
        </div>;
      }) : <div className="empty-checklist"><div className="empty-icon"><Coffee size={22} /></div><strong>여유로운 하루가 기다려요.</strong><span>오늘 챙길 준비물이 없어요.</span></div>}</div>
      <button className="add-item-button" onClick={addSupply}><span><Plus size={16} /></span> 준비물 추가하기</button>
      <div className={`checklist-message ${remainingCount === 0 ? "all-ready" : ""}`}><span>{remainingCount === 0 ? <CheckCheck size={18} /> : <ArrowDownRight size={17} />}</span>{remainingCount === 0 ? "모든 준비가 끝났어요!" : "남은 준비물을 잊지 마세요!"}</div>
    </section>
    <section className="tomorrow-section"><div className="section-heading"><div><div className="eyebrow">미리 준비하는 내일</div><h2>내일 가방에 챙길 것</h2></div><span className="tomorrow-date">{weekdays[tomorrow.getDay()]} · {relativeDate(tomorrow)}</span></div>
      {tomorrowItems.length ? <div className="tomorrow-items">{tomorrowItems.map(item => <div key={item} className="tomorrow-item"><Circle size={16} /><span>{item}</span></div>)}</div> : <div className="tomorrow-empty"><Sparkles size={16} />내일은 챙길 준비물이 없어요. 여유를 즐겨요!</div>}
    </section>
    {editingTemplate && <section className="panel template-panel"><div className="template-head"><div><div className="eyebrow">다은이에게 맞게 설정하기</div><h3>요일별 기본 준비물</h3></div><button className="icon-button" onClick={() => setEditingTemplate(false)} aria-label="요일별 목록 편집 닫기"><X size={18} /></button></div>
      <p>변경한 준비물은 다음 해당 요일부터 자동으로 반영돼요.</p>
      <div className="template-days">{weekdayNames.slice(1).concat(weekdayNames[0]).map((label, index) => {
        const day = index < 6 ? index + 1 : 0;
        return <TemplateDay key={day} day={day} label={label} items={templates[day] ?? []} updateItems={items => updateTemplate(day, items)} />;
      })}</div>
    </section>}
  </>;
}

function TemplateDay({ day, label, items, updateItems }: { day: number; label: string; items: string[]; updateItems: (items: string[]) => void }) {
  return <div className="template-day"><div className="template-day-label">{weekdays[day]}</div><div className="template-input-row"><input value={items.join(", ")} onChange={event => updateItems(event.target.value.split(",").map(value => value.trim()).filter(Boolean))} placeholder="준비물 없음" /></div><small>쉼표(,)로 항목을 구분해 주세요</small><span className="template-day-number">{label}</span></div>;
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
    <PageHeader eyebrow="차근차근 쌓아가는 공부 습관" title="저녁 공부" subtitle={studyItems.length ? "오늘 배울 것에 집중해 봐요." : "오늘은 공부 일정이 없어요. 원하면 공부 항목을 추가해 보세요."} right={<span className="page-date"><Clock3 size={15} /> {relativeDate(now)} · {weekday >= 1 && weekday <= 5 ? "오후 9–10시" : "정해진 시간 없음"}</span>} />
    <div className="study-layout">
      <section className="panel timer-panel"><div className="timer-panel-header"><div><div className="eyebrow">오늘의 집중 시간</div><h2>나만의 공부 한 시간</h2></div><span className="timer-tag"><span className={timer?.startedAt ? "live-dot" : ""} />{timer?.startedAt ? "공부 중" : "60분 타이머"}</span></div>
        <div className="timer-display"><svg className="timer-ring" viewBox="0 0 220 220"><circle className="timer-track" cx="110" cy="110" r="96" /><circle className="timer-progress" cx="110" cy="110" r="96" style={{ strokeDashoffset: `${603 * (1 - percent / 100)}` }} /></svg><div className="timer-value"><span>{formatDuration(timerRemaining)}</span><small>{timer?.startedAt ? "공부에 집중해요" : timerElapsed ? "타이머 일시 정지" : "준비되면 시작해요"}</small></div></div>
        <div className="timer-controls">{timer?.startedAt ? <button className="button button-dark" onClick={pauseTimer}><Pause size={16} fill="currentColor" /> 잠시 멈추기</button> : <button className="button button-primary" onClick={startTimer}><Play size={16} fill="currentColor" /> {timerElapsed ? "공부 이어하기" : "공부 시작하기"}</button>}<button className="icon-button timer-reset" onClick={resetTimer} title="타이머 초기화"><RotateCcw size={17} /></button></div>
        <div className="timer-meta"><span><Clock3 size={15} /> {formatDuration(timerElapsed)} 공부했어요</span><span>{Math.round(percent)}% 진행</span></div>
      </section>
      <section className="panel study-list-panel"><div className="study-list-head"><div><div className="eyebrow">오늘의 공부 계획</div><h2>공부할 항목</h2></div><button className="icon-button add-study" onClick={() => promptStudyItem()} title="공부 항목 추가"><Plus size={19} /></button></div>
        <div className="study-plan-summary"><span>{studyItems.length}개 항목</span><span className={plannedTotal > 60 ? "over-plan" : ""}>{plannedTotal}분 계획 {plannedTotal > 60 && <span title="공부 계획이 60분을 넘었어요">· 60분 초과</span>}</span></div>
        <div className="study-list">{studyItems.length ? studyItems.map(item => {
          const isComplete = studyLog.completedIds.includes(item.id);
          return <div className={`study-item ${isComplete ? "completed" : ""}`} key={item.id}>
            <button className="study-check" onClick={() => toggleStudy(item.id)} aria-label={`${item.title} ${isComplete ? "완료 취소" : "완료"}`}>{isComplete ? <Check size={14} /> : null}</button>
            <div className="study-item-copy"><strong>{item.title}</strong><small>{item.subject || "공부"}{item.dueDate ? ` · 마감 ${relativeDate(new Date(`${item.dueDate}T00:00:00`))}` : ""}</small></div>
            <span className="study-minutes">{item.minutes}<small>분</small></span>
            <div className="study-item-actions"><button title="공부 항목 수정" onClick={() => promptStudyItem(item)}><Edit2 size={13} /></button><button title="공부 항목 삭제" onClick={() => updateStudyItems(weekday, studyItems.filter(value => value.id !== item.id))}><Trash2 size={14} /></button></div>
          </div>;
        }) : <div className="empty-study"><BookOpen size={21} /><span>오늘은 공부 계획이 없어요. 편안한 저녁 보내세요.</span></div>}</div>
        <button className="add-study-row" onClick={() => promptStudyItem()}><Plus size={15} /> 공부 항목 추가하기</button>
      </section>
    </div>
    <section className="panel recommendation-panel"><div className="recommendation-title"><span className="recommend-icon"><Sparkles size={18} /></span><div><div className="eyebrow">간단하고 똑똑한 공부 계획</div><h2>60분 공부 추천 시간표</h2></div><span className="rules-badge">규칙 기반 추천</span></div>
      {plannedTotal > 60 && <div className="study-warning"><Bell size={15} /> 계획이 공부 시간보다 {plannedTotal - 60}분 길어요. 중요도에 따라 우선순위를 정하거나 예상 시간을 조정해 보세요.</div>}
      {recommended.length ? <div className="recommendation-rows">{recommended.map(item => <div className="recommend-row" key={item.id}><span className={`priority-mark priority-${item.priority}`} /><span className="recommend-name">{item.title}<small>{item.subject || "공부"}{item.dueDate ? ` · 마감 ${relativeDate(new Date(`${item.dueDate}T00:00:00`))}` : ""}</small></span><div className="recommend-track"><span style={{ width: `${item.recommendedMinutes / 60 * 100}%` }} /></div><strong>{item.recommendedMinutes}<small>분</small></strong></div>)}</div> : <div className="recommend-empty">공부 항목을 추가하면 중요도와 마감일을 고려해 시간표를 추천해 드려요.</div>}
      <div className="recommend-note"><Sparkles size={13} /> 중요도와 다가오는 마감일을 고려해 60분 안에 배분해요.</div>
    </section>
    <div className="study-footer-note"><Flame size={15} />다은아, 집중한 한 시간이 분명 큰 힘이 될 거예요.</div>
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
    <PageHeader eyebrow="차곡차곡 쌓아온 다은이의 기록" title="기록" subtitle="작은 성공도 모이면 멋진 변화가 돼요." right={<span className="page-date">{relativeDate(startOfWeek)} – {relativeDate(days[6])}</span>} />
    <div className="stats-grid">
      <div className="panel stat-card"><div className="stat-top"><span className="stat-icon coral"><AlarmClock size={18} /></span><span className="stat-trend"><TrendingUp size={14} /> 이번 주</span></div><div className="stat-number">{wakeRate}<small>%</small></div><div className="stat-label">기상 성공률</div><div className="stat-caption">성공 {successes.length}회 · 실패 {Math.max(0, wakeLogs.length - successes.length)}회</div></div>
      <div className="panel stat-card"><div className="stat-top"><span className="stat-icon purple"><Clock3 size={18} /></span><span className="stat-trend">이번 주</span></div><div className="stat-number">{Math.floor(weeklyStudySeconds / 3600)}<small>시간</small> {Math.floor(weeklyStudySeconds % 3600 / 60)}<small>분</small></div><div className="stat-label">공부한 시간</div><div className="stat-caption">공부 항목 {completedTasks}개 완료</div></div>
      <div className="panel stat-card"><div className="stat-top"><span className="stat-icon mint"><Flame size={18} /></span><span className="stat-trend">평균 기상 시간</span></div><div className="stat-number">{averageMinutes ? `${String(Math.floor(averageMinutes / 60)).padStart(2, "0")}:${String(averageMinutes % 60).padStart(2, "0")}` : "—"}</div><div className="stat-label">QR 인증 기상 시간</div><div className="stat-caption">{successes.length ? "좋은 생활 리듬을 만들고 있어요" : "첫 기상 기록을 기다리고 있어요"}</div></div>
    </div>
    <section className="panel weekly-panel"><div className="weekly-head"><div><div className="eyebrow">한눈에 보는 이번 주</div><h2>꾸준히 해내는 모습이 멋져요.</h2></div><span className="week-range">{relativeDate(startOfWeek)} – {relativeDate(days[6])}</span></div>
      <div className="week-bars">{days.map(date => {
        const dayKey = dateKey(date);
        const wake = data.wakeLogs[dayKey];
        const study = data.studyByDate[dayKey];
        const height = study ? Math.min(100, study.actualSeconds / 3600 * 100) : 4;
        return <div className="week-day" key={dayKey}><div className="bar-stack"><span className={`wake-mini-bar ${wake?.success ? "good" : wake ? "missed" : ""}`} /><div className="study-bar-track"><span style={{ height: `${height}%` }} /></div></div><small>{weekdayNames[date.getDay()]}</small><span className="week-day-date">{date.getDate()}</span></div>;
      })}</div><div className="chart-legend"><span><i className="legend-wake" /> 기상 인증</span><span><i className="legend-study" /> 공부 시간</span></div>
    </section>
    <div className="history-grid">
      <section className="panel history-panel"><div className="history-head"><div><div className="eyebrow">아침 루틴</div><h2>기상 기록</h2></div><AlarmClock size={18} /></div>
        {wakeHistory.length ? wakeHistory.map(log => <div className="history-row" key={log.date}><span className={`history-status ${log.success ? "success" : "missed"}`}>{log.success ? <Check size={13} /> : <X size={13} />}</span><div><strong>{new Date(`${log.date}T12:00:00`).toLocaleDateString("ko-KR", { weekday: "short", month: "short", day: "numeric" })}</strong><small>예정 {log.scheduled}</small></div><span className="history-result">{log.success && log.authenticatedAt ? new Date(log.authenticatedAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }) : "놓침"}</span></div>) : <div className="history-empty">기상 인증 기록이 여기에 표시돼요.</div>}
      </section>
      <section className="panel history-panel"><div className="history-head"><div><div className="eyebrow">저녁 공부</div><h2>공부 기록</h2></div><BookOpen size={18} /></div>
        {studyHistory.length ? studyHistory.map(log => <div className="history-row" key={log.date}><span className={`history-status ${log.finished || log.completedIds.length ? "success" : "missed"}`}>{log.finished ? <Check size={13} /> : <Clock3 size={13} />}</span><div><strong>{new Date(`${log.date}T12:00:00`).toLocaleDateString("ko-KR", { weekday: "short", month: "short", day: "numeric" })}</strong><small>공부 항목 {log.completedIds.length}개 완료</small></div><span className="history-result">{Math.floor(log.actualSeconds / 60)}분</span></div>) : <div className="history-empty">공부 기록이 여기에 표시돼요.</div>}
      </section>
    </div>
  </>;
}
