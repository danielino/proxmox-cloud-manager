import { createContext, useContext } from 'react';

export interface TaskEntry {
  taskId: string;
  label: string;
  clusterId: string;
}

export type AddTaskFn = (task: TaskEntry) => void;

export const TaskContext = createContext<AddTaskFn>(() => {});

export function useAddTask(): AddTaskFn {
  return useContext(TaskContext);
}
