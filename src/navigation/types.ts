import type { TaskType } from '../types/models';

export type MainTabParamList = {
  Today: undefined;
  History: undefined;
  AI: undefined;
};

export type RootStackParamList = {
  MainTabs: undefined;
  Settings: undefined;
  NotificationTaskAction: {
    taskId: string;
    dateISO: string;
    taskTitle?: string;
    taskType?: TaskType;
  };
};
