// Shared types for IPC communication and permissions

export interface Settings {
  searchEngine?: string;
  theme?: 'light' | 'dark' | 'system';
  language?: string;
  languageConfirmed?: boolean;
  showBookmarksBar?: boolean;
  historyEnabled?: boolean;
  doNotTrack?: boolean;
  downloadsDir?: string;
  
  permissions?: {
    notifications?: boolean;
    location?: boolean;
    camera?: boolean;
    microphone?: boolean;
    bluetooth?: boolean;
    speakerSelection?: boolean;
  };
  
  security?: {
    httpsOnly?: boolean;
    blockPopups?: boolean;
    allowInsecureLocalhost?: boolean;
    allowCertBypass?: boolean;
  };
  
  media?: {
    autoplay?: 'allow' | 'limit' | 'block';
  };
  
  startup?: {
    mode?: 'home' | 'restore' | 'custom';
    urls?: string[];
  };
  
  web3?: {
    preferredWallet?: string;
  };
  
  // Per-origin permission maps
  notificationsOrigins?: Record<string, 'granted' | 'denied'>;
  locationOrigins?: Record<string, 'granted' | 'denied'>;
  popupOrigins?: Record<string, 'allow' | 'block'>;
  
  // Data arrays
  bookmarks?: Bookmark[];
  history?: HistoryEntry[];
  lastSessionTabs?: string[];
  lastSessionGroups?: TabGroup[];
  lastSessionTabGroups?: Array<{ groupId?: string }>;
}

export interface Bookmark {
  id: string;
  title: string;
  url: string;
}

export interface HistoryEntry {
  id: string;
  title: string;
  url: string;
  ts: number;
}

export interface TabGroup {
  id: string;
  title: string;
  colorKey: number;
  collapsed?: boolean;
}

export interface StoredNotification {
  id: string;
  ts: number;
  title: string;
  body?: string;
  origin?: string;
  icon?: string;
}

export interface GeolocationPromptData {
  origin: string;
}

export interface GeolocationResponseData {
  origin: string;
  allow: boolean;
}

export interface PopupPromptData {
  origin: string;
  url: string;
}

export interface PopupDecisionData {
  origin: string;
  allow: boolean;
  remember?: boolean;
}

export interface NotificationShowData {
  title: string;
  options?: {
    body?: string;
    silent?: boolean;
    icon?: string;
    origin?: string;
  };
  origin?: string;
  id?: string;
}

export interface BluetoothDevice {
  deviceId: string;
  deviceName: string;
}

export interface BluetoothSelectData {
  devices: BluetoothDevice[];
}

export interface BluetoothSelectResponse {
  deviceId?: string;
}

export interface SSLInfo {
  host: string;
  port: number;
  protocol: string;
  cipher: any;
  certificate: any;
  chain: any[];
}

export interface VaultEntry {
  id?: string;
  origin: string;
  username: string;
  password: string;
}

export interface VaultStatus {
  exists: boolean;
  unlocked: boolean;
}

export interface DownloadItem {
  id: string;
  url: string;
  filename: string;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted';
  totalBytes?: number;
  receivedBytes?: number;
  startTime: number;
  endTime?: number;
}

export interface UpdateState {
  checking: boolean;
  available: boolean;
  downloaded: boolean;
  version?: string;
  progress?: number;
}
