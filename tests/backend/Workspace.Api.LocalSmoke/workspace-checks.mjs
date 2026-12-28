import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';

export async function checkWorkspace({ call, request, sql, options, expireLimits, password }) {
    expireLimits();
    const endpoint = 'workspace.php';
    const csrf = (await call('auth.php', 200, undefined, undefined, options)).csrf_token;
    const post = (status, action, fields) => call(endpoint, status, { action, ...fields }, csrf, options);
    const query = (status, params = '') => call(endpoint + params, status, undefined, undefined, options);
    const remove = (status, params) => call(endpoint + params, status, undefined, csrf, { ...options, method: 'DELETE' });
    const initial = await query(200);
    assert.equal(initial.storage.quota_bytes, 100 * 1024 * 1024);
    assert.ok(initial.storage.used_bytes > 0);
    const initialBoard = initial.boards.find(board => board.corporate_account_id === null).id;
    const sharedBoard = initial.boards.find(board => board.corporate_account_id !== null).id;
    const foreign = { jar: new Map() };
    const guest = await call('auth.php', 200, undefined, undefined, foreign);
    await call('auth.php', 200, { action: 'login', username: '@SmokeOwner', password: 'SignupSmoke8!' }, guest.csrf_token, foreign);
    const foreignCsrf = (await call('auth.php', 200, undefined, undefined, foreign)).csrf_token;
    await call(endpoint + '?board_id=' + initialBoard, 404, undefined, undefined, foreign);
    assert.equal((await call(endpoint + '?board_id=' + sharedBoard, 200, undefined, undefined, foreign)).board.id, sharedBoard);
    const { flag: teamFlag } = await post(201, 'create_flag', { board_id: sharedBoard, name: 'Shared organization flag' });
    const { board: secondSharedBoard } = await call(endpoint, 201, {
        action: 'create_board', name: 'Another corporate board', board_type: 'corporate',
        corporate_account_id: initial.boards.find(item => item.id === sharedBoard).corporate_account_id,
    }, foreignCsrf, foreign);
    assert.ok((await query(200, '?board_id=' + secondSharedBoard.id)).flags.some(item => item.id === teamFlag.id));
    assert.ok(!(await query(200, '?board_id=' + initialBoard)).flags.some(item => item.id === teamFlag.id));
    const { list: sharedList } = await post(201, 'create_list', { board_id: sharedBoard, name: 'Shared list from manager' });
    assert.ok((await call(endpoint + '?board_id=' + sharedBoard, 200, undefined, undefined, foreign))
        .lists.some(list => list.id === sharedList.id));
    const { board_id: sharedCopyId } = await call(endpoint, 201,
        { action: 'copy_board', board_id: sharedBoard }, foreignCsrf, foreign);
    const sharedCopy = await query(200, '?board_id=' + sharedCopyId);
    assert.equal(sharedCopy.board.corporate_account_id, initial.boards.find(item => item.id === sharedBoard).corporate_account_id);
    assert.ok(sharedCopy.lists.some(list => list.name === sharedList.name && list.id !== sharedList.id));
    const { note: sharedNote } = await post(201, 'create_note', { board_id: sharedBoard, title: 'Shared note' });
    await call(endpoint, 200, { action: 'delete_note', note_id: sharedNote.id }, foreignCsrf, foreign);
    assert.equal(sql('SELECT count(*) FROM notes WHERE id = ' + sharedNote.id), '0');
    await remove(403, '?board_id=' + sharedBoard);
    await remove(200, '?list_id=' + sharedList.id);
    const trash = id => '?board_id=' + id + '&view=trash';
    const sharedTrash = await query(200, trash(secondSharedBoard.id));
    assert.ok(sharedTrash.lists.some(item => item.id === sharedList.id && item.task_count === 0));
    assert.deepEqual((await call(endpoint + trash(sharedBoard), 200, undefined, undefined, foreign)).lists, []);
    await call(endpoint + trash(initialBoard), 404, undefined, undefined, foreign);
    await call(endpoint, 404, { action: 'clear_trash', board_id: initialBoard }, foreignCsrf, foreign);
    assert.equal((await call(endpoint, 200, { action: 'clear_trash', board_id: sharedBoard }, foreignCsrf, foreign)).cleared, 0);
    await query(422, '?view=trash');
    await call(endpoint, 403, { action: 'create_board', name: 'No CSRF' }, undefined, options);
    await call(endpoint, 413, JSON.stringify({ action: 'create_board', name: 'a'.repeat(8192) }), csrf, options);
    await remove(409, '?board_id=' + initialBoard);

    const { board } = await post(201, 'create_board', { name: '  Smoke Workspace ', description: 'Intro' });
    assert.equal(board.name, 'Smoke Workspace');
    await post(409, 'create_board', { name: board.name });
    assert.equal((await post(200, 'update_board', { board_id: board.id, name: 'Updated workspace', board_type: 'community' })).board.name,
        'Updated workspace');

    const { list: source } = await post(201, 'create_list', { board_id: board.id, name: 'QA_ exact', new_flag_name: 'Smoke source flag' });
    const { list: target } = await post(201, 'create_list', { board_id: board.id, name: 'QA alternate' });
    assert.ok(source.flag.id);
    const personalWorkspace = await query(200, '?board_id=' + initialBoard);
    assert.ok(personalWorkspace.flags.some(item => item.id === source.flag.id));
    assert.ok(!(await query(200, '?board_id=' + sharedBoard)).flags.some(item => item.id === source.flag.id));
    await post(404, 'create_list', { board_id: sharedBoard, name: 'Cross-space flag', flag_id: source.flag.id });
    const { task: crossBoardTask } = await post(201, 'create_task', {
        list_id: personalWorkspace.lists[0].id, title: 'Use the same flag on another board', flag_id: source.flag.id, is_important: true,
    });
    assert.equal(crossBoardTask.flag.id, source.flag.id);
    const monday = new Date();
    monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
    const week = monday.toISOString().slice(0, 10);
    const today = new Date();
    const month = today.toISOString().slice(0, 7) + '-01';
    const nextMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
    const homeQuery = (id, shown = month) => `?board_id=${id}&view=home&month=${shown}&current_week=${week}`;
    const home = await query(200, homeQuery(board.id));
    assert.equal(typeof home.first_name, 'string');
    assert.ok(home.task_count > 0);
    assert.equal(home.recent_tasks[0].id, crossBoardTask.id);
    assert.equal(home.recent_tasks[0].list_name, personalWorkspace.lists[0].name);
    assert.equal(home.recent_tasks[0].counts_for_week, false);
    assert.ok(!('recent_items' in home));
    const organizationHome = await query(200, homeQuery(sharedBoard));
    assert.ok(!organizationHome.recent_tasks.some(item => item.id === crossBoardTask.id));
    await query(422, homeQuery(board.id, 'invalid'));
    await call(endpoint + homeQuery(initialBoard), 404, undefined, undefined, foreign);
    const marked = await query(200, '?board_id=' + initialBoard + '&view=flag:' + source.flag.id);
    assert.ok(marked.lists.some(item => item.id === source.id));
    assert.ok(marked.tasks.some(item => item.id === crossBoardTask.id));
    const favorites = await query(200, '?board_id=' + board.id + '&view=important');
    assert.ok(favorites.lists.some(item => item.id === personalWorkspace.lists[0].id));
    assert.ok(favorites.tasks.some(item => item.id === crossBoardTask.id));
    const organizationView = await query(200, '?board_id=' + sharedBoard + '&view=flag:' + source.flag.id);
    assert.deepEqual(organizationView, { lists: [], tasks: [], notes: [] });
    await query(422, '?view=important');
    await call(endpoint + '?board_id=' + initialBoard + '&view=important', 404, undefined, undefined, foreign);
    await post(200, 'toggle_task', { task_id: crossBoardTask.id, is_completed: true });
    const homeAfterCompletion = await query(200, homeQuery(board.id));
    assert.ok(!homeAfterCompletion.recent_tasks.some(task => task.id === crossBoardTask.id));
    assert.equal(homeAfterCompletion.week_completed_count, home.week_completed_count);
    assert.equal(homeAfterCompletion.week_planned_count, home.week_planned_count);
    assert.equal(homeAfterCompletion.task_count, home.task_count - 1);
    await post(200, 'delete_task', { task_id: crossBoardTask.id });
    await post(409, 'create_list', { board_id: board.id, name: source.name, new_flag_name: 'Must roll back' });
    assert.equal(sql("SELECT count(*) FROM user_flags WHERE name = 'Must roll back'"), '0');
    await call(endpoint, 404, { action: 'create_task', list_id: source.id, title: 'Foreign' }, foreignCsrf, foreign);

    const dueDate = new Date().toISOString().slice(0, 10);
    await post(200, 'update_list', { list_id: source.id, name: source.name,
        due_date: dueDate, flag_id: source.flag.id });
    const readSource = async () => (await query(200, '?board_id=' + board.id)).lists.find(list => list.id === source.id);
    assert.equal((await readSource()).due_date, dueDate);
    await post(200, 'update_list', { list_id: source.id, name: source.name,
        description: 'Saved description', theme: 'violet', flag_id: source.flag.id });
    assert.equal((await readSource()).due_date, dueDate);
    await post(422, 'update_list', { list_id: source.id, name: source.name, due_date: '2000-01-01' });
    const { flag } = await post(201, 'create_flag', { board_id: board.id, name: 'Standalone flag' });
    const { task: recurring } = await post(201, 'create_task', { list_id: source.id, title: 'Metadata check',
        location: 'Office', scheduled_time: '10:05', description: 'Calendar annotation', urgency: 2, is_important: true,
        due_date: dueDate, repeat_interval: 'weekly', flag_id: flag.id });
    assert.equal(recurring.flag.id, flag.id);
    assert.equal(recurring.repeat_interval, 'weekly');
    assert.equal(recurring.scheduled_time, '10:05:00');
    sql(`UPDATE tasks SET created_at = '${week}T00:00:00Z'::timestamptz - interval '14 days' WHERE id = ${recurring.id}`);
    const calendar = await query(200, homeQuery(board.id));
    assert.deepEqual(calendar.events.find(item => item.id === recurring.id), {
        id: recurring.id, title: recurring.title, date: dueDate,
        parent_task_id: null, is_completed: false, is_repeat: false, is_projected: false, repeat_interval: 'weekly', time: '10:05:00', duration_minutes: null, is_deadline: false,
        board_id: board.id, board_name: 'Updated workspace', description: 'Calendar annotation', list_theme: 'violet',
    });
    assert.ok(calendar.event_count > 0);
    assert.equal(calendar.recent_tasks.find(task => task.id === recurring.id).counts_for_week, true);
    assert.ok(calendar.week_planned_count > 0);
    const nextCalendar = await query(200, homeQuery(board.id, nextMonth));
    assert.equal(nextCalendar.event_count, calendar.event_count);
    const nextMonthDate = new Date(nextMonth + 'T00:00:00Z');
    const daysBeforeNextMonth = (nextMonthDate.getUTCDay() + 6) % 7;
    const nextGridStart = new Date(nextMonthDate);
    nextGridStart.setUTCDate(1 - daysBeforeNextMonth);
    assert.equal(nextCalendar.events.some(item => item.id === recurring.id && !item.is_projected), dueDate >= nextGridStart.toISOString().slice(0, 10));
    const nextMonthTitle = 'Calendar next month';
    const { task: futureTask } = await post(201, 'create_task', { list_id: target.id, title: nextMonthTitle, deadline: nextMonth, scheduled_time: '13:00', duration_minutes: 45 });
    assert.equal(futureTask.duration_minutes, 45);
    assert.equal(futureTask.location, null);
    const followingCalendar = await query(200, homeQuery(board.id, nextMonth));
    assert.ok(followingCalendar.events.some(event => event.id === futureTask.id && event.date === nextMonth && event.is_deadline && event.time === '13:00:00'));
    assert.ok((await query(200, homeQuery(board.id))).events.some(event => event.id === futureTask.id));
    sql(`UPDATE tasks SET deadline = DATE '2027-03-14' WHERE id = ${futureTask.id}`);
    const weekMove = { task_id: futureTask.id, title: 'Stale title', calendar_deadline: true,
        calendar_week_source: '2027-03-14', calendar_date: '2027-03-12' };
    await post(422, 'update_task', { ...weekMove, calendar_date: '2027-03-15' });
    await post(200, 'update_task', weekMove);
    await post(409, 'update_task', weekMove);
    await post(200, 'update_task', { ...weekMove, calendar_week_source: '2027-03-12', calendar_date: '2027-03-14' });
    const shortMonth = await query(200, homeQuery(board.id, '2027-02-01'));
    assert.ok(shortMonth.events.some(event => event.id === futureTask.id && event.date === '2027-03-14'));
    sql(`UPDATE tasks SET deadline = DATE '2027-03-15' WHERE id = ${futureTask.id}`);
    assert.ok(!(await query(200, homeQuery(board.id, '2027-02-01'))).events.some(event => event.id === futureTask.id));
    await call(endpoint, 404, { action: 'update_task', task_id: futureTask.id, title: 'Foreign edit',
        calendar_date: nextMonth, calendar_deadline: true }, foreignCsrf, foreign);
    await post(200, 'update_task', { task_id: futureTask.id, title: 'Updated calendar deadline',
        description: 'Updated annotation', calendar_date: nextMonth, calendar_deadline: true, scheduled_time: '14:00', duration_minutes: 90 });
    const updatedDeadline = (await query(200, homeQuery(board.id, nextMonth))).events.find(event => event.id === futureTask.id);
    assert.deepEqual(updatedDeadline, { ...followingCalendar.events.find(event => event.id === futureTask.id),
        title: 'Updated calendar deadline', description: 'Updated annotation', time: '14:00:00', duration_minutes: 90 });
    await post(200, 'update_task', { task_id: futureTask.id, title: 'Updated calendar deadline', scheduled_time: null });
    const allDayDeadline = (await query(200, homeQuery(board.id, nextMonth))).events.find(event => event.id === futureTask.id);
    assert.equal(allDayDeadline.time, null);
    assert.equal(allDayDeadline.duration_minutes, null);
    await post(422, 'create_task', { list_id: target.id, due_date: dueDate, title: 'Duration without start', duration_minutes: 30 });
    const fullEdit = { task_id: futureTask.id, edit_properties: true, title: 'Edited in composer',
        description: 'Edited annotation', is_important: true, urgency: 3, location: 'Office',
        new_flag_name: 'Calendar edit', flag_id: null, due_date: nextMonth, deadline: null,
        scheduled_time: '09:15', duration_minutes: 45, repeat_interval: null };
    await call(endpoint, 404, { action: 'update_task', ...fullEdit }, foreignCsrf, foreign);
    await post(200, 'update_task', fullEdit);
    const editedEvent = (await query(200, homeQuery(board.id, nextMonth))).events.find(event => event.id === futureTask.id);
    assert.deepEqual(editedEvent, { ...allDayDeadline, title: fullEdit.title, description: fullEdit.description,
        is_deadline: false, time: '09:15:00', duration_minutes: 45 });
    await post(409, 'delete_task', { task_id: futureTask.id });
    await post(200, 'delete_task', { task_id: futureTask.id, calendar_delete: true });
    assert.ok(!(await query(200, homeQuery(board.id, nextMonth))).events.some(event => event.id === futureTask.id));
    expireLimits();
    await post(422, 'create_task', { list_id: source.id, title: 'Time needs location', scheduled_time: '12:00' });
    await post(409, 'delete_task', { task_id: recurring.id });
    await post(200, 'toggle_task', { task_id: recurring.id, is_completed: true });
    const completedCalendar = await query(200, homeQuery(board.id));
    assert.equal(completedCalendar.week_completed_count, calendar.week_completed_count + 1);
    assert.ok(!completedCalendar.recent_tasks.some(task => task.id === recurring.id));
    assert.ok(completedCalendar.events.some(event => event.id === recurring.id && event.is_completed));
    assert.equal(completedCalendar.event_count, calendar.event_count - 1);
    assert.equal(completedCalendar.week_planned_count, calendar.week_planned_count);
    assert.equal(completedCalendar.task_count, calendar.task_count - 1);
    await post(409, 'delete_task', { task_id: recurring.id });
    await post(200, 'stop_task_repeat', { task_id: recurring.id });
    await post(200, 'delete_task', { task_id: recurring.id });

    const createTask = (list_id, title) => post(201, 'create_task', { list_id, title });
    const parallel = await Promise.all(Array.from({ length: 12 }, (_, index) => createTask(target.id, 'Concurrent task ' + index)));
    assert.equal(new Set(parallel.map(({ task }) => task.id)).size, parallel.length);
    assert.equal(sql('SELECT count(*), count(DISTINCT sort_order) FROM tasks WHERE list_id = ' + target.id), '12|12');
    const { task: first } = await createTask(source.id, 'First movable');
    const { task: second } = await createTask(source.id, 'Second movable');
    const { task: destination } = await createTask(target.id, 'At destination');
    await post(404, 'reorder_task', { task_id: first.id, target_task_id: destination.id });
    await post(200, 'reorder_task', { task_id: first.id, target_task_id: second.id });
    const move = { task_id: first.id, target_list_id: target.id, target_task_id: destination.id };
    const taskOrder = () => sql('SELECT id, list_id, sort_order FROM tasks WHERE board_id = ' + board.id + ' ORDER BY id');
    const beforeMove = taskOrder();
    sql(`CREATE FUNCTION smoke_reject_move() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Private smoke database failure'; END; $$;
        CREATE CONSTRAINT TRIGGER smoke_reject_move AFTER UPDATE ON tasks
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.list_id IS DISTINCT FROM NEW.list_id)
        EXECUTE FUNCTION smoke_reject_move()`);
    try {
        const denied = await request(endpoint, { action: 'move_task', ...move }, csrf, options);
        assert.equal(denied.response.status, 503);
        assert.deepEqual(denied.body, { success: false, error: 'Сервис задач временно недоступен.' });
        assert.equal(taskOrder(), beforeMove);
    } finally {
        sql('DROP TRIGGER smoke_reject_move ON tasks; DROP FUNCTION smoke_reject_move()');
    }
    await post(200, 'move_task', move);
    await post(200, 'update_task', { task_id: first.id, title: 'Moved and edited' });
    await post(200, 'toggle_task', { task_id: first.id, is_completed: true });
    const workspace = await query(200, '?board_id=' + board.id);
    const moved = workspace.tasks.find(task => task.id === first.id);
    assert.equal(moved.list_id, target.id);
    assert.equal(moved.is_completed, true);
    assert.equal(moved.title, 'Moved and edited');
    const search = await query(200, '?search=' + encodeURIComponent('QA_'));
    assert.ok(search.results.some(result => result.tasks.some(task => task.id === second.id)));
    assert.ok(!search.results.some(result => result.tasks.some(task => task.id === destination.id)));
    await post(200, 'delete_task', { task_id: first.id });

    await post(422, 'duplicate_task', {});
    await call(endpoint, 404, { action: 'duplicate_task', task_id: destination.id }, foreignCsrf, foreign);
    const { task: parentTask } = await post(201, 'create_task', { list_id: source.id, title: 'Parent task' });
    const { task: childTask } = await post(201, 'create_task', { list_id: source.id, parent_task_id: parentTask.id, title: 'Child task' });
    await post(404, 'create_task', { list_id: target.id, parent_task_id: parentTask.id, title: 'Wrong board parent' });
    await post(404, 'create_task', { list_id: source.id, parent_task_id: childTask.id, title: 'Nested too deeply' });
    assert.equal((await query(200, '?board_id=' + board.id)).tasks.find(task => task.id === childTask.id).parent_task_id, parentTask.id);
    const duplicatedParent = await post(201, 'duplicate_task', { task_id: parentTask.id });
    assert.equal(duplicatedParent.title, 'Parent task (1)');
    assert.equal((await post(201, 'duplicate_task', { task_id: parentTask.id })).title, 'Parent task (2)');
    const duplicatedChildren = (await query(200, '?board_id=' + board.id)).tasks.filter(task => task.parent_task_id === duplicatedParent.task_id);
    assert.equal(duplicatedChildren.length, 1);
    assert.equal(duplicatedChildren[0].title, childTask.title);
    assert.notEqual(duplicatedChildren[0].id, childTask.id);
    await post(200, 'move_task', { task_id: parentTask.id, target_list_id: target.id });
    const movedChild = (await query(200, '?board_id=' + board.id)).tasks.find(task => task.id === childTask.id);
    assert.equal(movedChild.list_id, target.id);
    assert.equal(movedChild.parent_task_id, parentTask.id);
    await post(200, 'delete_task', { task_id: parentTask.id, menu_delete: true });
    assert.ok(!(await query(200, '?board_id=' + board.id)).tasks.some(task => task.id === childTask.id));
    expireLimits();
    await post(422, 'create_task', { list_id: source.id, parent_task_id: duplicatedParent.task_id,
        title: 'Repeating child', due_date: nextMonth, repeat_interval: 'weekly' });

    const { note } = await post(201, 'create_note', { board_id: board.id, title: 'Smoke note', body: 'a📝' });
    const reorder = { item_type: 'note', item_id: note.id, target_item_type: 'list', target_item_id: target.id, insert_before: true };
    await post(200, 'set_note_pinned', { note_id: note.id, is_pinned: true });
    await post(409, 'reorder_workspace_item', reorder);
    await post(200, 'set_note_pinned', { note_id: note.id, is_pinned: false });
    await post(200, 'reorder_workspace_item', reorder);
    const reordered = await query(200, '?board_id=' + board.id);
    assert.ok(reordered.notes.find(item => item.id === note.id).sort_order < reordered.lists.find(item => item.id === target.id).sort_order);

    const imageUrl = '/api/notes/' + note.id + '/image';
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jKZkAAAAASUVORK5CYII=', 'base64');
    async function image(method, status, jar, token, bytes) {
        const headers = new Headers({ Cookie: [...jar].map(([key, value]) => key + '=' + value).join('; ') });
        if (token) headers.set('X-CSRF-Token', token);
        const body = bytes && new FormData();
        if (body) {
            body.set('image', new Blob([bytes]), 'test.png');
            body.set('offset', '99');
        }
        const response = await fetch(process.env.TODO_INN_SMOKE_ORIGIN + imageUrl, {
            method, headers, body, signal: AbortSignal.timeout(5000),
        });
        assert.equal(response.status, status);
        return response;
    }
    await image('POST', 403, options.jar, undefined, png);
    await image('GET', 404, foreign.jar);
    await image('POST', 404, foreign.jar, foreignCsrf, png);
    const formats = [
        ['image/jpeg', Buffer.from('ffd8ff', 'hex')],
        ['image/gif', Buffer.from('GIF89a')],
        ['image/webp', Buffer.from('524946461000000057454250696d616765', 'hex')],
        ['image/heic', Buffer.from('00000018667479706865696300000000', 'hex')],
        ['image/avif', Buffer.from('00000018667479706176696600000000', 'hex')],
        ['image/png', png],
    ];
    for (const [mime, bytes] of formats) {
        const upload = await image('POST', 200, options.jar, csrf, bytes);
        assert.deepEqual((await upload.json()).data.image, { url: imageUrl, mime, offset: 3 });
        const download = await image('GET', 200, options.jar);
        assert.equal(download.headers.get('content-type'), mime);
        assert.equal(download.headers.get('content-disposition'), 'inline');
        assert.equal(download.headers.get('x-content-type-options'), 'nosniff');
        assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);
    }
    await post(422, 'copy_board', {});
    await call(endpoint, 404, { action: 'copy_board', board_id: board.id }, foreignCsrf, foreign);
    await post(200, 'set_note_pinned', { note_id: note.id, is_pinned: true });
    await post(200, 'set_list_pinned', { list_id: source.id, is_pinned: true });
    const { task: copyCompleted } = await post(201, 'create_task', {
        list_id: target.id, title: 'Completed in copy', flag_id: flag.id,
    });
    await post(200, 'toggle_task', { task_id: copyCompleted.id, is_completed: true });
    const { task: copyRecurring } = await post(201, 'create_task', {
        list_id: source.id, title: 'Recurring in copy', due_date: nextMonth, repeat_interval: 'weekly', flag_id: flag.id,
    });
    const { board_id: firstCopy, name: firstCopyName } = await post(201, 'copy_board', { board_id: board.id });
    assert.equal(firstCopyName, 'Updated workspace 1');
    const originalForCopy = await query(200, '?board_id=' + board.id);
    const copied = await query(200, '?board_id=' + firstCopy);
    assert.equal(copied.board.name, firstCopyName);
    assert.equal(copied.board.description, originalForCopy.board.description);
    assert.equal(copied.board.board_type, originalForCopy.board.board_type);
    assert.equal(copied.board.personal_space_id, originalForCopy.board.personal_space_id);
    assert.equal(copied.lists.length, originalForCopy.lists.length);
    assert.equal(copied.tasks.length, originalForCopy.tasks.length);
    assert.equal(copied.notes.length, originalForCopy.notes.length);
    const copiedSource = copied.lists.find(item => item.name === source.name);
    assert.notEqual(copiedSource.id, source.id);
    assert.equal(copiedSource.flag.id, source.flag.id);
    assert.equal(copiedSource.theme, 'violet');
    assert.equal(copiedSource.is_pinned, true);
    const copiedCompleted = copied.tasks.find(item => item.title === copyCompleted.title);
    assert.notEqual(copiedCompleted.id, copyCompleted.id);
    assert.equal(copiedCompleted.is_completed, true);
    assert.equal(copiedCompleted.flag.id, flag.id);
    const copiedRecurring = copied.tasks.find(item => item.title === copyRecurring.title);
    assert.equal(copiedRecurring.list_id, copiedSource.id);
    assert.equal(copiedRecurring.repeat_interval, 'weekly');
    assert.equal(sql(`SELECT repeat_series_id IS DISTINCT FROM (SELECT repeat_series_id FROM tasks WHERE id = ${copyRecurring.id}) FROM tasks WHERE id = ${copiedRecurring.id}`), 't');
    const copiedParent = copied.tasks.find(item => item.title === 'Parent task (1)');
    assert.ok(copied.tasks.some(item => item.parent_task_id === copiedParent.id && item.title === childTask.title));
    const copiedNote = copied.notes.find(item => item.title === note.title);
    assert.notEqual(copiedNote.id, note.id);
    assert.equal(copiedNote.is_pinned, true);
    assert.equal(copiedNote.image.url, '/api/notes/' + copiedNote.id + '/image');
    assert.equal(sql(`SELECT image_data = (SELECT image_data FROM notes WHERE id = ${note.id}) FROM notes WHERE id = ${copiedNote.id}`), 't');
    const { name: secondCopyName } = await post(201, 'copy_board', { board_id: board.id });
    assert.equal(secondCopyName, 'Updated workspace 2');
    const parallelCopies = await Promise.all([
        post(201, 'copy_board', { board_id: board.id }),
        post(201, 'copy_board', { board_id: board.id }),
    ]);
    assert.deepEqual(parallelCopies.map(item => item.name).sort(), ['Updated workspace 3', 'Updated workspace 4']);
    assert.equal((await post(201, 'copy_board', { board_id: firstCopy })).name, 'Updated workspace 5');
    await post(422, 'duplicate_list', {});
    await post(422, 'duplicate_note', {});
    await call(endpoint, 404, { action: 'duplicate_list', list_id: target.id }, foreignCsrf, foreign);
    await call(endpoint, 404, { action: 'duplicate_note', note_id: note.id }, foreignCsrf, foreign);
    const firstListCopy = await post(201, 'duplicate_list', { list_id: target.id });
    assert.equal(firstListCopy.name, 'QA alternate (1)');
    const secondListCopy = await post(201, 'duplicate_list', { list_id: target.id });
    assert.equal(secondListCopy.name, 'QA alternate (2)');
    assert.equal((await post(201, 'duplicate_list', { list_id: firstListCopy.item_id })).name, 'QA alternate (3)');
    const sourceListCopy = await post(201, 'duplicate_list', { list_id: source.id });
    const listCopyBoard = await query(200, '?board_id=' + board.id);
    const duplicatedList = listCopyBoard.lists.find(item => item.id === firstListCopy.item_id);
    assert.equal(duplicatedList.board_id, board.id);
    assert.equal(duplicatedList.name, firstListCopy.name);
    const duplicatedCompleted = listCopyBoard.tasks.find(item => item.list_id === firstListCopy.item_id && item.title === copyCompleted.title);
    assert.equal(duplicatedCompleted.title, copyCompleted.title);
    assert.equal(duplicatedCompleted.is_completed, true);
    assert.equal(duplicatedCompleted.flag.id, flag.id);
    assert.notEqual(duplicatedCompleted.id, copyCompleted.id);
    const duplicatedRecurring = listCopyBoard.tasks.find(item => item.list_id === sourceListCopy.item_id && item.title === copyRecurring.title);
    assert.equal(duplicatedRecurring.repeat_interval, copyRecurring.repeat_interval);
    assert.equal(sql(`SELECT repeat_series_id IS DISTINCT FROM (SELECT repeat_series_id FROM tasks WHERE id = ${copyRecurring.id}) FROM tasks WHERE id = ${duplicatedRecurring.id}`), 't');
    const copiedListParent = listCopyBoard.tasks.find(item => item.list_id === sourceListCopy.item_id && item.title === 'Parent task (1)');
    assert.ok(listCopyBoard.tasks.some(item => item.parent_task_id === copiedListParent.id && item.title === childTask.title));
    const firstNoteCopy = await post(201, 'duplicate_note', { note_id: note.id });
    assert.equal(firstNoteCopy.name, 'Smoke note (1)');
    assert.equal((await post(201, 'duplicate_note', { note_id: note.id })).name, 'Smoke note (2)');
    const noteCopyBoard = await query(200, '?board_id=' + board.id);
    const duplicatedNote = noteCopyBoard.notes.find(item => item.id === firstNoteCopy.item_id);
    assert.equal(duplicatedNote.board_id, board.id);
    assert.equal(duplicatedNote.body, note.body);
    assert.equal(duplicatedNote.is_pinned, true);
    assert.equal(duplicatedNote.image.url, '/api/notes/' + duplicatedNote.id + '/image');
    assert.equal(sql(`SELECT image_data = (SELECT image_data FROM notes WHERE id = ${note.id}) FROM notes WHERE id = ${duplicatedNote.id}`), 't');
    const limit = 5 * 1024 * 1024;
    const maxImage = Buffer.concat([png, Buffer.alloc(limit - png.length)]);
    const beforeImage = (await query(200, '?board_id=' + board.id)).storage.used_bytes - png.length;
    await image('POST', 200, options.jar, csrf, maxImage);
    assert.equal((await query(200, '?board_id=' + board.id)).storage.used_bytes, beforeImage + maxImage.length);
    await image('POST', 422, options.jar, csrf, Buffer.concat([maxImage, Buffer.from([0])]));
    const oversizedRequestStatus = await new Promise((resolve, reject) => {
        const upload = httpRequest(new URL(imageUrl, process.env.ASPNETCORE_URLS), {
            method: 'POST',
            headers: {
                Cookie: [...options.jar].map(([key, value]) => key + '=' + value).join('; '),
                'X-CSRF-Token': csrf, 'Content-Type': 'multipart/form-data; boundary=smoke',
                'Content-Length': limit + 64 * 1024 + 1, Expect: '100-continue',
            },
            signal: AbortSignal.timeout(5000),
        });
        upload.on('response', response => {
            response.resume();
            resolve(response.statusCode);
            upload.end();
        });
        upload.on('continue', () => upload.destroy(new Error('Oversized upload was accepted')));
        upload.on('error', reject);
        upload.flushHeaders();
    });
    assert.equal(oversizedRequestStatus, 413);
    assert.equal((await (await image('GET', 200, options.jar)).arrayBuffer()).byteLength, maxImage.length);
    await post(200, 'update_note', { note_id: note.id, title: 'Shorter note', body: '📝' });
    assert.equal((await query(200, '?board_id=' + board.id)).notes.find(item => item.id === note.id).image.offset, 2);
    await image('DELETE', 200, options.jar, csrf);
    await image('GET', 404, options.jar);

    await remove(200, '?list_id=' + source.id);
    const personalTrash = (await query(200, trash(initialBoard))).lists;
    assert.equal((await query(200, '?board_id=' + initialBoard)).trash_has_items, true);
    const trashedCard = personalTrash.find(item => item.id === source.id);
    assert.equal(trashedCard.board_name, 'Updated workspace');
    assert.equal(trashedCard.list.name, source.name);
    assert.equal(trashedCard.list.flag.id, source.flag.id);
    assert.equal(trashedCard.task_count, trashedCard.tasks.length);
    assert.ok(trashedCard.tasks.some(task => task.id === second.id));
    assert.ok(!('user_id' in trashedCard.list));
    assert.ok(trashedCard.tasks.every(task => !('user_id' in task) && !('repeat_series_id' in task)));
    const archived = JSON.parse(sql('SELECT snapshot FROM workspace_list_trash WHERE list_id = ' + source.id));
    assert.equal(archived.list.id, source.id);
    assert.ok(archived.tasks.some(task => task.id === second.id));
    assert.ok(!(await query(200, '?board_id=' + board.id)).lists.some(item => item.id === source.id));
    assert.ok(!(await query(200, '?search=' + encodeURIComponent(source.name))).results.some(item => item.id === source.id));
    await call(endpoint, 403, { action: 'clear_trash', board_id: initialBoard }, undefined, options);
    assert.equal((await post(200, 'clear_trash', { board_id: initialBoard })).cleared, 1);
    assert.deepEqual((await query(200, trash(initialBoard))).lists, []);
    assert.ok((await query(200, trash(sharedBoard))).lists.some(item => item.id === sharedList.id));
    assert.equal((await post(200, 'clear_trash', { board_id: sharedBoard })).cleared, 1);
    assert.deepEqual((await query(200, trash(sharedBoard))).lists, []);
    assert.equal(sql('SELECT count(*) FROM tasks WHERE id = ' + second.id), '0');
    await remove(200, '?board_id=' + board.id);
    assert.ok((await query(200, '?board_id=' + initialBoard)).flags.some(item => item.id === source.flag.id));
    assert.equal(sql('SELECT count(*) FROM notes WHERE id = ' + note.id), '0');
    assert.equal((await query(200, '?board_id=' + initialBoard)).board.id, initialBoard);
    expireLimits();
    await call(endpoint, 403, { action: 'create_space', name: 'No CSRF' }, undefined, options);
    await post(422, 'create_space', { name: ' ', icon: 'user' });
    await post(422, 'create_space', { name: 'Invalid color', accent: 'rgb(-1, 0, 0)' });
    const encode = svg => Buffer.from(svg).toString('base64');
    await post(422, 'create_space', {
        name: 'External icon', icon: 'custom',
        icon_svg: encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><image href="https://example.test/a"/></svg>'),
    });
    await post(422, 'create_space', {
        name: 'Styled icon', icon: 'custom',
        icon_svg: encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0" style="fill:red"/></svg>'),
    });
    const svg = encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="#483D8B"/></svg>');
    const { board_id: spaceBoardId } = await post(201, 'create_space', {
        name: 'Personal space', description: 'Private space', icon: 'custom', icon_svg: svg, accent: '#483D8B',
    });
    const isolated = await query(200, '?board_id=' + spaceBoardId);
    const spaceId = isolated.board.personal_space_id;
    const space = isolated.personal_spaces.find(item => item.id === spaceId);
    assert.deepEqual([space.name, space.description, space.icon, space.accent], ['Personal space', 'Private space', 'custom', '#483d8b']);
    assert.match(Buffer.from(space.icon_svg, 'base64').toString(), /<circle/);
    assert.deepEqual(isolated.flags, []);
    assert.deepEqual(isolated.lists, []);
    assert.equal((await query(200)).board.id, initial.board.id);
    await remove(409, '?board_id=' + spaceBoardId);
    const { board_id: monoBoardId } = await post(201, 'create_space', { name: 'Monochrome workspace', description: 'First line\nSecond line', icon: 'plane', accent: 'monochrome' });
    const mono = await query(200, '?board_id=' + monoBoardId);
    const monoSpace = mono.personal_spaces.find(item => item.id === mono.board.personal_space_id);
    assert.deepEqual([monoSpace.icon, monoSpace.accent, monoSpace.description], ['plane', 'monochrome', 'First line\nSecond line']);
    await call(endpoint + '?board_id=' + spaceBoardId, 404, undefined, undefined, foreign);
    await call(endpoint, 404, { action: 'create_board', name: 'Foreign space', personal_space_id: spaceId }, foreignCsrf, foreign);
    const { board: sibling } = await post(201, 'create_board', { name: 'Sibling board', personal_space_id: spaceId });
    assert.equal(sibling.personal_space_id, spaceId);
    const { board: movingBoard } = await post(201, 'create_board', { name: 'Board to move' });
    const { flag: movingFlag } = await post(201, 'create_flag', { board_id: movingBoard.id, name: 'Move with board' });
    const { list: movingList } = await post(201, 'create_list', { board_id: movingBoard.id, name: 'Keep list', flag_id: movingFlag.id });
    const { task: movingTask } = await post(201, 'create_task', { list_id: movingList.id, title: 'Keep task', flag_id: movingFlag.id });
    const { note: movingNote } = await post(201, 'create_note', { board_id: movingBoard.id, title: 'Keep note', flag_id: movingFlag.id });
    await post(422, 'move_board', { board_id: movingBoard.id, target_space_id: movingBoard.personal_space_id });
    await post(404, 'move_board', { board_id: sharedBoard, target_space_id: spaceId });
    await call(endpoint, 404, { action: 'move_board', board_id: movingBoard.id, target_space_id: spaceId }, foreignCsrf, foreign);
    await post(200, 'move_board', { board_id: movingBoard.id, target_space_id: spaceId });
    const movedBoardView = await query(200, '?board_id=' + movingBoard.id);
    assert.equal(movedBoardView.board.personal_space_id, spaceId);
    const globalQuery = '?board_id=' + initialBoard + '&scope=global';
    const combined = await query(200, globalQuery);
    assert.ok(combined.lists.some(item => item.id === movingList.id));
    assert.ok(combined.tasks.some(item => item.id === movingTask.id));
    assert.ok(combined.notes.some(item => item.id === movingNote.id));
    assert.ok(combined.flags.some(item => item.id === movingFlag.id));
    const movedFlagId = movedBoardView.lists.find(item => item.id === movingList.id).flag.id;
    assert.ok((await query(200, globalQuery + '&view=flag:' + movedFlagId)).lists.some(item => item.id === movingList.id));
    const globalHome = await query(200, homeQuery(initialBoard) + '&scope=global');
    assert.ok(globalHome.recent_tasks.some(item => item.id === movingTask.id && item.board_id === movingBoard.id));
    await call(endpoint + globalQuery, 404, undefined, undefined, foreign);
    assert.equal(movedBoardView.lists.find(item => item.id === movingList.id).flag.name, movingFlag.name);
    assert.equal(movedBoardView.tasks.find(item => item.id === movingTask.id).flag.name, movingFlag.name);
    assert.equal(movedBoardView.notes.find(item => item.id === movingNote.id).flag.name, movingFlag.name);
    assert.ok(!(await query(200, '?board_id=' + initialBoard)).flags.some(item => item.id === movedBoardView.lists.find(list => list.id === movingList.id).flag.id));
    await post(200, 'move_board', { board_id: movingBoard.id, target_space_id: null });
    assert.equal((await query(200, '?board_id=' + movingBoard.id)).board.personal_space_id, null);
    await remove(200, '?board_id=' + movingBoard.id);
    const { flag: isolatedFlag } = await post(201, 'create_flag', { board_id: sibling.id, name: 'Isolated flag' });
    assert.ok((await query(200, '?board_id=' + spaceBoardId)).flags.some(item => item.id === isolatedFlag.id));
    assert.ok(!(await query(200, '?board_id=' + initialBoard)).flags.some(item => item.id === isolatedFlag.id));
    await post(404, 'create_list', { board_id: initialBoard, name: 'Wrong space flag', flag_id: isolatedFlag.id });
    const { list: isolatedList } = await post(201, 'create_list', {
        board_id: spaceBoardId, name: 'Isolated list', flag_id: isolatedFlag.id, is_important: true,
    });
    assert.ok((await query(200, '?board_id=' + sibling.id + '&view=important')).lists.some(item => item.id === isolatedList.id));
    assert.ok(!(await query(200, '?board_id=' + initialBoard + '&view=important')).lists.some(item => item.id === isolatedList.id));
    await remove(200, '?list_id=' + isolatedList.id);
    assert.ok((await query(200, trash(sibling.id))).lists.some(item => item.id === isolatedList.id && item.list.flag.id === isolatedFlag.id));
    assert.deepEqual((await query(200, trash(initialBoard))).lists, []);
    assert.equal((await post(200, 'clear_trash', { board_id: initialBoard })).cleared, 0);
    assert.equal((await post(200, 'clear_trash', { board_id: sibling.id })).cleared, 1);
    assert.equal((await remove(200, '?board_id=' + spaceBoardId)).replacement_board_id, sibling.id);

    expireLimits();
    await call(endpoint, 404, { action: 'update_space', space_id: spaceId, name: 'Foreign rename' }, foreignCsrf, foreign);
    await post(200, 'update_space', { space_id: spaceId, name: 'Renamed space', icon: 'plane', description: 'Edited', accent: '#145980' });
    const updatedSpace = (await query(200)).personal_spaces.find(item => item.id === spaceId);
    assert.deepEqual([updatedSpace.name, updatedSpace.icon, updatedSpace.icon_svg, updatedSpace.accent, updatedSpace.description],
        ['Renamed space', 'plane', null, '#145980', 'Edited']);
    const { space_id: originalId } = await post(200, 'update_space', { name: 'Renamed original space', icon: 'book', accent: 'monochrome' });
    assert.equal((await query(200, '?board_id=' + initialBoard)).personal_spaces.find(item => item.id === originalId).is_original, true);
    await post(409, 'move_board', { board_id: sibling.id, target_space_id: originalId });
    await post(422, 'archive_space', { space_id: spaceId, reason: 'x'.repeat(241) });
    await call(endpoint, 403, { action: 'archive_space', space_id: spaceId }, undefined, options);
    const archiveResponse = await post(200, 'archive_space', { space_id: spaceId, reason: 'Project complete' });
    assert.ok(Date.parse(archiveResponse.archived_at) <= Date.now());
    assert.equal(archiveResponse.replacement_board_id, initialBoard);
    const archivedView = await query(200, '?board_id=' + sibling.id);
    const archiveRecord = archivedView.personal_spaces.find(item => item.id === spaceId);
    assert.equal(archiveRecord.archive_reason, 'Project complete');
    assert.ok(Date.parse(archiveRecord.created_at) <= Date.parse(archiveRecord.archived_at));
    assert.ok(archivedView.boards.some(item => item.id === sibling.id));
    assert.ok(!(await query(200, globalQuery)).lists.some(item => item.id === movingList.id));
    assert.equal((await query(200)).board.id, initial.board.id);
    await post(409, 'create_task', { list_id: archivedView.lists[0].id, title: 'Blocked in archive' });
    await post(409, 'create_task', { inbox_board_id: sibling.id, title: 'Inbox blocked in archive' });
    await post(409, 'create_flag', { board_id: sibling.id, name: 'Blocked flag' });
    await post(409, 'copy_board', { board_id: sibling.id });
    await post(409, 'create_board', { personal_space_id: spaceId, name: 'Blocked board' });
    await post(409, 'update_list', { list_id: archivedView.lists[0].id, name: 'Blocked edit' });
    await post(404, 'update_space', { space_id: spaceId, name: 'Blocked settings' });
    await post(409, 'delete_space', { space_id: spaceId, mode: 'delayed', password });
    await post(409, 'archive_space', { space_id: spaceId });
    await call(endpoint, 404, { action: 'restore_space', space_id: spaceId }, foreignCsrf, foreign);
    await post(200, 'restore_space', { space_id: spaceId });
    assert.equal((await query(200)).personal_spaces.find(item => item.id === spaceId).archive_reason, '');
    await post(404, 'restore_space', { space_id: spaceId });
    await post(200, 'archive_space', { space_id: originalId });
    assert.ok((await query(200, '?board_id=' + initialBoard)).personal_spaces.find(item => item.id === originalId).archived_at);
    await post(409, 'create_board', { name: 'Blocked original board' });
    await post(200, 'restore_space', { space_id: originalId });
    assert.equal((await query(200)).personal_spaces.find(item => item.id === originalId).archived_at, null);
    const setDeletion = (status, id, mode, confirmation = password) =>
        post(status, 'delete_space', { space_id: id, mode, password: confirmation });
    await setDeletion(403, spaceId, 'delayed', 'Wrong password');
    await call(endpoint, 403, { action: 'delete_space', space_id: spaceId, mode: 'delayed', password }, undefined, options);
    const delayedAt = Date.now();
    const delayed = await setDeletion(200, spaceId, 'delayed');
    const untilDelayed = Date.parse(delayed.delete_at) - delayedAt;
    assert.ok(untilDelayed >= 86_390_000 && untilDelayed <= 86_410_000);
    const pending = await query(200, '?board_id=' + sibling.id);
    assert.ok(pending.personal_spaces.some(item => item.id === spaceId && item.delete_at === delayed.delete_at));
    const frozenList = pending.lists[0];
    await post(409, 'create_task', { list_id: frozenList.id, title: 'Blocked in pending space' });
    await post(409, 'create_flag', { board_id: sibling.id, name: 'Blocked flag' });
    await post(409, 'copy_board', { board_id: sibling.id });
    await post(409, 'create_board', { personal_space_id: spaceId, name: 'Blocked board' });
    await post(409, 'update_list', { list_id: frozenList.id, name: 'Blocked edit' });
    await post(404, 'update_space', { space_id: spaceId, name: 'Cannot edit pending' });
    await call(endpoint, 404, { action: 'undo_space_deletion', space_id: spaceId }, foreignCsrf, foreign);
    await post(200, 'undo_space_deletion', { space_id: spaceId });
    assert.equal((await query(200)).personal_spaces.find(item => item.id === spaceId).delete_at, null);

    const namedList = (await query(200, '?board_id=' + sibling.id)).lists[0];
    const immediateAt = Date.now();
    const immediate = await setDeletion(200, spaceId, 'immediate');
    assert.ok(Date.parse(immediate.delete_at) - immediateAt >= 25_000 && Date.parse(immediate.delete_at) - immediateAt <= 35_000);
    const hidden = await query(200);
    assert.ok(!hidden.personal_spaces.some(item => item.id === spaceId));
    assert.ok(!hidden.boards.some(item => item.id === sibling.id));
    assert.ok(hidden.undo_spaces.some(item => item.id === spaceId));
    await query(404, '?board_id=' + sibling.id);
    await post(404, 'create_flag', { board_id: sibling.id, name: 'Not visible' });
    await post(404, 'create_board', { personal_space_id: spaceId, name: 'No new board' });
    await post(200, 'undo_space_deletion', { space_id: spaceId });
    assert.ok((await query(200, '?board_id=' + sibling.id)).lists.some(item => item.id === namedList.id));

    expireLimits();
    await setDeletion(200, spaceId, 'immediate');
    await setDeletion(200, monoSpace.id, 'delayed');
    await post(409, 'archive_space', { space_id: originalId });
    await setDeletion(409, originalId, 'delayed');
    await post(200, 'undo_space_deletion', { space_id: monoSpace.id });
    await setDeletion(200, originalId, 'immediate');
    await query(404, '?board_id=' + initialBoard);
    await post(200, 'undo_space_deletion', { space_id: originalId });
    await query(200, '?board_id=' + initialBoard);

    sql("UPDATE personal_spaces SET delete_at = clock_timestamp() - interval '1 second' WHERE id = " + spaceId);
    await post(404, 'undo_space_deletion', { space_id: spaceId });
    for (let attempt = 0; attempt < 36 && sql('SELECT count(*) FROM personal_spaces WHERE id = ' + spaceId) !== '0'; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 500));
    }
    assert.equal(sql('SELECT count(*) FROM personal_spaces WHERE id = ' + spaceId), '0');
    assert.equal(sql('SELECT count(*) FROM boards WHERE id = ' + sibling.id), '0');
    assert.equal(sql('SELECT count(*) FROM task_lists WHERE id = ' + namedList.id), '0');
    expireLimits();
    const { board: moveBoard } = await post(201, 'create_board', { name: 'Move destination', board_type: 'personal' });
    const { list: moveList } = await post(201, 'create_list', { board_id: initialBoard, name: 'Move source' });
    const { task: moveTask } = await post(201, 'create_task', { list_id: moveList.id, title: 'Preserved move task' });
    await post(200, 'move_list', { list_id: moveList.id, target_board_id: moveBoard.id });
    const movedWorkspace = await query(200, '?board_id=' + moveBoard.id);
    assert.ok(movedWorkspace.lists.some(list => list.id === moveList.id));
    assert.ok(movedWorkspace.tasks.some(task => task.id === moveTask.id && task.list_id === moveList.id));
    assert.ok(!(await query(200, '?board_id=' + initialBoard)).lists.some(list => list.id === moveList.id));
    const { note: moveNote } = await post(201, 'create_note', { board_id: initialBoard, title: 'Preserved move note', body: 'Keep this text' });
    await post(404, 'move_note', { note_id: moveNote.id, target_board_id: sharedBoard });
    await post(200, 'move_note', { note_id: moveNote.id, target_board_id: moveBoard.id });
    assert.ok((await query(200, '?board_id=' + moveBoard.id)).notes.some(note => note.id === moveNote.id && note.body === 'Keep this text'));
    assert.ok(!(await query(200, '?board_id=' + initialBoard)).notes.some(note => note.id === moveNote.id));
    await post(200, 'delete_note', { note_id: moveNote.id });
    assert.equal(sql('SELECT count(*) FROM notes WHERE id = ' + moveNote.id), '0');
    console.log('Space settings, password confirmation, delayed/immediate deletion, undo, isolation and purge verified.');

    expireLimits();
    const { task: inboxTask } = await post(201, 'create_task', { inbox_board_id: moveBoard.id, title: 'Calendar inbox task' });
    const { task: anotherInboxTask } = await post(201, 'create_task', { inbox_board_id: moveBoard.id, title: 'Another inbox task' });
    assert.equal(inboxTask.list_id, anotherInboxTask.list_id);
    const inbox = await query(200, '?board_id=' + initialBoard + '&view=inbox');
    assert.ok(inbox.lists.some(list => list.id === inboxTask.list_id && list.name === 'Входящие'));
    assert.ok(inbox.tasks.some(task => task.id === inboxTask.id));
    assert.ok(!inbox.tasks.some(task => task.id === moveTask.id));
    await call(endpoint, 404, { action: 'create_task', inbox_board_id: moveBoard.id, title: 'Foreign inbox' }, foreignCsrf, foreign);

    const calendarTask = (await post(201, 'create_task', {
        inbox_board_id: moveBoard.id, inbox_calendar_day: '2027-01-03', title: 'Dated quick note'
    })).task;
    const identicalDay = (await post(201, 'create_task', {
        inbox_board_id: moveBoard.id, inbox_calendar_day: '2027-01-03', title: 'Another dated quick note'
    })).task;
    assert.equal(calendarTask.list_id, identicalDay.list_id);
    const headerTask = (await post(201, 'create_task', {
        inbox_board_id: moveBoard.id, inbox_calendar_day: null, title: 'Header quick note'
    })).task;
    const calendarInbox = await query(200, '?board_id=' + initialBoard + '&view=inbox');
    assert.equal((await query(200, '?board_id=' + initialBoard)).inbox_count,
        calendarInbox.lists.length + calendarInbox.notes.length);
    assert.equal(calendarInbox.lists.find(list => list.id === calendarTask.list_id)?.name, '03.01.2027');
    assert.equal(calendarInbox.lists.find(list => list.id === headerTask.list_id)?.name, 'Быстрые заметки. Календарь');

    console.log('Workspace access, boards, lists, task ordering, search, notes, image upload, list trash, personal space archives and access isolation verified.');
}
