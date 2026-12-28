export type Id = number;
export type WorkspaceStorage = { used_bytes: number; quota_bytes: number };

export type Flag = { id: Id; name: string; color: string; board_id?: Id; source_board_id?: Id };
export type Board = {
  id: Id;
  name: string;
  description: string;
  board_type: string;
  corporate_account_id: Id | null;
  personal_space_id?: Id | null;
};
export type PersonalSpace = {
  id: Id | null;
  name: string;
  description: string;
  icon: string;
  icon_svg: string | null;
  accent: string | null;
  is_original?: boolean;
  delete_at?: string | null;
  created_at?: string | null;
  archived_at?: string | null;
  archive_reason?: string;
};
export type SpaceDeletionMode = 'delayed' | 'immediate';
export type UndoSpace = { id: Id; name: string; delete_at: string };
export type Task = {
  id: Id;
  list_id: Id;
  parent_task_id?: Id | null;
  title: string;
  description: string;
  is_completed: boolean;
  is_important: boolean;
  urgency: number;
  due_date: string | null;
  deadline: string | null;
  location: string | null;
  scheduled_time: string | null;
  duration_minutes?: number | null;
  repeat_interval?: string | null;
  flag: Flag | null;
};
export type List = {
  id: Id;
  board_id: Id;
  name: string;
  description: string;
  created_at: string;
  due_date: string | null;
  is_important: boolean;
  is_pinned: boolean;
  sort_order: number;
  theme: string;
  flag: Flag | null;
};
export type Note = {
  id: Id;
  board_id: Id;
  title: string;
  body: string;
  annotation: string;
  created_at: string;
  is_important: boolean;
  is_pinned: boolean;
  sort_order: number;
  theme: string;
  image: { url: string; mime: string; offset: number } | null;
  flag: Flag | null;
};
export type Profile = {
  id: Id;
  username: string;
  email: string;
  secondary_email: string | null;
  account_type: string;
  about: string | null;
  github_url: string | null;
  telegram_url: string | null;
  preferred_theme: string;
  avatar: string | null;
};
export type ProfileDraft = {
  username: string; email: string; secondary_email: string; about: string; github_url: string; telegram_url: string; preferred_theme: string; avatar: string | null;
  current_password: string;
  new_password: string;
  confirm_password: string;
};
export type SearchResult = List & { board_name: string; tasks: Task[]; flags: Flag[] };
export type Notification = { id: Id; sender: string; message: string; created_at: string; is_read: boolean };

export type HomeTask = {
  id: Id;
  title: string;
  list_name: string;
  counts_for_week: boolean;
  created_at: string;
};
export type WorkspaceHomeData = {
  first_name: string;
  task_count: number;
  week_planned_count: number;
  week_completed_count: number;
  recent_tasks: HomeTask[];
  events: HomeCalendarEvent[];
};

export type HomeCalendarEvent = {
  parent_task_id?: Id | null;
  id: Id;
  board_id: Id;
  board_name: string;
  list_theme: string;
  title: string;
  description: string;
  date: string;
  time: string | null;
  duration_minutes?: number | null;
  is_deadline: boolean;
  is_completed?: boolean;
  repeat_interval?: string | null;
  is_repeat?: boolean;
  is_projected?: boolean;
};
