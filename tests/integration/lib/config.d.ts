type App = 'api' | 'web' | 'admin' | 'landing';
export const root: string;
export const apps: Record<App | 'mobile', string>;
export const ports: Record<App | 'control', number>;
export const urls: Record<App | 'control', string>;
