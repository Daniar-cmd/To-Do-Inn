import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';

export async function checkWorkspace({ call, request, sql, options, expireLimits }) {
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
        id: recurring.id, title: recurring.title, date: dueDate, time: '10:05:00', is_deadline: false,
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
    assert.equal(nextCalendar.events.some(item => item.id === recurring.id), dueDate >= nextGridStart.toISOString().slice(0, 10));
    const nextMonthTitle = 'Calendar next month';
    const { task: futureTask } = await post(201, 'create_task', { list_id: target.id, title: nextMonthTitle, deadline: nextMonth, scheduled_time: '13:00', location: 'Office' });
    const followingCalendar = await query(200, homeQuery(board.id, nextMonth));
    assert.ok(followingCalendar.events.some(event => event.id === futureTask.id && event.date === nextMonth && event.is_deadline && event.time === '13:00:00'));
    assert.ok((await query(200, homeQuery(board.id))).events.some(event => event.id === futureTask.id));
    sql(`UPDATE tasks SET deadline = DATE '2027-03-14' WHERE id = ${futureTask.id}`);
    const shortMonth = await query(200, homeQuery(board.id, '2027-02-01'));
    assert.ok(shortMonth.events.some(event => event.id === futureTask.id && event.date === '2027-03-14'));
    sql(`UPDATE tasks SET deadline = DATE '2027-03-15' WHERE id = ${futureTask.id}`);
    assert.ok(!(await query(200, homeQuery(board.id, '2027-02-01'))).events.some(event => event.id === futureTask.id));
    await post(200, 'toggle_task', { task_id: futureTask.id, is_completed: true });
    await post(200, 'delete_task', { task_id: futureTask.id });
    await post(422, 'create_task', { list_id: source.id, title: 'Time needs location', scheduled_time: '12:00' });
    await post(409, 'delete_task', { task_id: recurring.id });
    await post(200, 'toggle_task', { task_id: recurring.id, is_completed: true });
    const completedCalendar = await query(200, homeQuery(board.id));
    assert.equal(completedCalendar.week_completed_count, calendar.week_completed_count + 1);
    assert.ok(!completedCalendar.recent_tasks.some(task => task.id === recurring.id));
    assert.ok(!completedCalendar.events.some(event => event.id === recurring.id));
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
    console.log('Workspace access, boards, lists, task ordering, search, notes, image upload, list trash and access isolation verified.');
}
