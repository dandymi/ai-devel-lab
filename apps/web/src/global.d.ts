export {};

declare global {
  interface Window {
    devera?: {
      isDesktop: boolean;
      platform: string;
      onMenuAction?: (callback: (action: string) => void) => () => void;
    };
  }
}
