import { imageUploadMaxMiB } from '../uploadLimits.ts';

// Shared UI wording. API responses and server validation stay on the backend.
export const uiText = {
  actions: { add: 'Добавить', create: 'Создать', save: 'Сохранить', cancel: 'Отмена', delete: 'Удалить', close: 'Закрыть' },
  feedback: { loading: 'Загрузка…', saving: 'Сохраняем…', adding: 'Добавляем…', deleting: 'Удаляем…', error: 'Не удалось выполнить действие. Попробуйте ещё раз.' },
  creator: { newList: 'Новый список', newNote: 'Новая заметка', switchToList: 'Переключить на создание списка', switchToNote: 'Переключить на создание заметки' },
  uploads: {
    imageTooLarge: `Изображение должно быть не больше ${imageUploadMaxMiB} МБ.`,
    avatarTooLarge: `Размер аватара не должен превышать ${imageUploadMaxMiB} МБ.`,
    avatarFormats: `JPEG, PNG или WebP до ${imageUploadMaxMiB} МБ`,
  },
  task: {
    markImportant: 'Отметить задачу звездой', removeImportant: 'Убрать отметку важной задачи',
    showOptions: 'Показать срочность, аннотацию и локацию', hideOptions: 'Скрыть дополнительные параметры задачи',
    chooseUrgency: 'Выбрать срочность', urgency: 'Срочность', annotation: 'Аннотация', location: 'Локация', flag: 'Флаг', date: 'Дата', time: 'Время',
    placeholder: 'Что нужно сделать?',
  },
};

export const taskUrgencyLevels = [
  { value: 1, mark: '!', label: 'Несрочно' },
  { value: 2, mark: '!!', label: 'Умеренная срочность' },
  { value: 3, mark: '!!!', label: 'Срочно' },
  { value: 4, mark: '!!!!', label: 'Критично' },
];

export const listThemes = [
  ['blue', 'Синяя тема'],
  ['violet', 'Фиолетовая тема'],
  ['green', 'Зелёная тема'],
  ['amber', 'Янтарная тема'],
  ['rose', 'Розовая тема'],
  ['sky', 'Голубая тема'],
];
