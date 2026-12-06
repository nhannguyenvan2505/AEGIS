import { Directory, File, Paths } from 'expo-file-system';
import { validDay } from '../farms/client';
import { profileNamespace } from '../profile/profileModel';

export type Task = { id: string; name: string; dueDate: string; completed: boolean; note?: string };

type Snapshot = { revision: number; tasks: Task[] };

const slotNames = ['tasks-a.json', 'tasks-b.json'];
const taskDirectory = (userId: string) =>
  new Directory(Paths.document, 'aegis-tasks', profileNamespace(userId));

function isTask(value: unknown): value is Task {
  if (!value || typeof value !== 'object') return false;
  const task = value as Partial<Task>;
  return (
    typeof task.id === 'string' &&
    typeof task.name === 'string' &&
    typeof task.dueDate === 'string' &&
    validDay(task.dueDate) &&
    typeof task.completed === 'boolean' &&
    (task.note === undefined || typeof task.note === 'string')
  );
}

function readSnapshot(directory: Directory): Snapshot {
  const files = slotNames.map(name => new File(directory, name)).filter(file => file.exists);
  let latest: Snapshot | undefined;
  for (const file of files) {
    const raw = file.textSync();
    try {
      const value: Partial<Snapshot> | null = JSON.parse(raw);
      if (
        typeof value?.revision === 'number' &&
        Number.isSafeInteger(value.revision) &&
        value.revision > (latest?.revision ?? 0) &&
        Array.isArray(value.tasks) &&
        value.tasks.every(isTask)
      ) {
        latest = { revision: value.revision, tasks: value.tasks };
      }
    } catch {
      // An incomplete snapshot must not hide the last readable one.
    }
  }
  if (latest) return latest;
  if (files.length) throw new Error('Không đọc được danh sách nhiệm vụ đã lưu.');
  return { revision: 0, tasks: [] };
}

export function readTasks(userId: string) {
  return readSnapshot(taskDirectory(userId)).tasks;
}

export function updateTasks(userId: string, change: (tasks: Task[]) => Task[]) {
  const directory = taskDirectory(userId);
  const current = readSnapshot(directory);
  const tasks = change(current.tasks);
  const revision = current.revision + 1;
  directory.create({ idempotent: true, intermediates: true });

  // Keep the last snapshot intact while committing to the alternate slot.
  const draft = new File(directory, 'tasks-draft.json');
  draft.create({ overwrite: true });
  draft.write(JSON.stringify({ revision, tasks }));
  draft.moveSync(new File(directory, slotNames[revision % slotNames.length]), { overwrite: true });
  return tasks;
}
