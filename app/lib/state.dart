import 'dart:async';
import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:flutter/widgets.dart';
import 'package:http/http.dart' as http;

import 'native.dart';

typedef Json = Map<String, dynamic>;

/// Set when the APK is built: --dart-define=SERVER=https://...
const builtInServer = String.fromEnvironment('SERVER');

class Problem implements Exception {
  const Problem(this.code);
  final String code;
}

/// Everything the screens show. One object, because every screen shows parts of the same answer.
class AppState extends ChangeNotifier with WidgetsBindingObserver {
  String? server, token;
  String language = 'ne', theme = 'system', model = '', version = '';
  Json? home;
  Json? config; // wards to choose from, and whether a code is sent by SMS
  int build = 0, _later = 0; // the installed version code, and the one "Later" was pressed for
  Json? _latest;
  List<Json>? places; // provinces, districts, municipalities of Nepal
  Json? updating; // {state: download | allow | install | failed, done: 0..1}
  Uint8List? photo;
  String? _photoAt;
  bool intro = false; // the first pages were seen
  bool ready = false, online = false, offline = false;
  Map<String, bool> permissions = const {'notifications': true, 'battery': true, 'lock_screen': true};
  List<Json> waitingHelp = [];
  final openAlert = ValueNotifier<String?>(null);
  final askConnect = ValueNotifier<String?>(null);
  final openPage = ValueNotifier<String?>(null); // help or profile, from a notification
  Timer? _timer;

  String t(String ne, String en) => language == 'ne' ? ne : en;
  String name(dynamic x, [String key = 'name']) {
    final ne = '${x['${key}_ne'] ?? ''}', en = '${x['${key}_en'] ?? ''}';
    return language == 'ne' || en.isEmpty ? ne : en;
  }

  Future<void> init() async {
    WidgetsBinding.instance.addObserver(this);
    final saved = await Native.load();
    server = saved['server'] as String?;
    // An update of the app can carry a new address of the same ward. It is signed with the ward's key, so take it over.
    if (builtInServer.isNotEmpty && builtInServer != saved['built_in']) {
      server = builtInServer;
      await Native.save({'server': builtInServer, 'built_in': builtInServer});
    }
    token = saved['token'] as String?;
    language = saved['language'] as String;
    theme = saved['theme'] as String;
    intro = saved['intro'] != null || saved['token'] != null;
    model = saved['model'] as String;
    version = saved['version'] as String;
    build = saved['build'] as int;
    _later = saved['update_later'] as int;
    online = saved['online'] as bool;
    if (saved['home'] case final String text) home = jsonDecode(text) as Json;
    if (saved['waiting_help'] case final String text) waitingHelp = (jsonDecode(text) as List).cast<Json>();
    permissions = await Native.permissions();
    ready = true;
    notifyListeners();
    Native.events.listen(_onEvent);
    if (token != null) {
      await Native.start();
      unawaited(refresh());
    }
    _timer = Timer.periodic(const Duration(seconds: 60), (_) => refresh());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) async {
    if (state != AppLifecycleState.resumed || !ready) return;
    permissions = await Native.permissions();
    notifyListeners();
    if (token != null) await Native.start();
    unawaited(refresh());
  }

  void _onEvent(Json e) {
    switch (e['type']) {
      case 'online':
        online = e['online'] as bool;
        notifyListeners();
        if (online) refresh();
      case 'open':
        openAlert.value = e['id'] as String;
        refresh();
      case 'page':
        openPage.value = e['page'] as String;
        refresh();
      case 'update':
        setUpdating(e);
      case 'alert':
        // While the app is on the screen Android only shows a small notification, so open a loud alert here.
        if ((e['level'] == 'danger' || e['level'] == 'warning') && WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed) openAlert.value = e['id'] as String;
        refresh();
      case 'connect':
        askConnect.value = e['server'] as String;
      case 'signed_out':
        token = null;
        home = null;
        notifyListeners();
      default: // a cancelled alert, an answer, a changed help request or risk
        refresh();
    }
  }

  // ---------- talking to the ward's server ----------
  /// [patient]: photos over a slow network, or a server that has to wake up first.
  Future<dynamic> _call(String method, String path, {Json? body, bool patient = false, String base = 'app'}) async {
    final request = http.Request(method, Uri.parse('$server/api/$base$path'));
    if (token != null) request.headers['Authorization'] = 'Bearer $token';
    if (body != null) {
      request.headers['Content-Type'] = 'application/json';
      request.body = jsonEncode(body);
    }
    final http.Response answer;
    try {
      answer = await http.Response.fromStream(await request.send().timeout(Duration(seconds: patient ? 75 : 15)));
    } on Exception {
      throw const Problem('NO_NETWORK');
    }
    dynamic data;
    try {
      data = jsonDecode(utf8.decode(answer.bodyBytes));
    } on FormatException {
      throw const Problem('NO_NETWORK'); // a login page of a Wi-Fi, or a proxy in between
    }
    if (answer.statusCode >= 400) throw Problem(data is Map ? '${data['code']}' : 'SERVER_ERROR');
    return data;
  }

  bool _refreshing = false, _again = false;
  Future<void> refresh() async {
    if (token == null) return;
    if (_refreshing) { _again = true; return; } // something changed meanwhile: ask once more afterwards
    _refreshing = true;
    try {
      await _sendWaitingHelp();
      home = await _call('GET', '/home') as Json;
      offline = false;
      await Native.save({'home': jsonEncode(home)});
      unawaited(_loadPhoto());
    } on Problem catch (p) {
      offline = p.code == 'NO_NETWORK' || p.code == 'SERVER_ERROR';
      if (p.code == 'REGISTER') {
        await Native.signOut();
        token = null;
      }
    } finally {
      _refreshing = false;
      notifyListeners();
    }
    if (_again) { _again = false; await refresh(); }
    if (!offline) unawaited(askUpdate());
  }

  // ---------- a newer app ----------
  void setUpdating(Json? state) {
    updating = state;
    notifyListeners();
  }

  Json? get update => (_latest?['code'] as int? ?? 0) > build ? _latest : null;
  bool get showUpdate => update != null && update!['code'] != _later && !offline && activeAlerts.isEmpty;

  Future<void> askUpdate() async {
    final text = await Native.update();
    _latest = text == null ? null : jsonDecode(text) as Json;
    notifyListeners();
  }

  Future<void> updateLater() async {
    _later = update!['code'] as int;
    notifyListeners();
    await Native.updateLater(_later);
  }

  Future<void> loadConfig() async {
    config = await _call('GET', '/config') as Json;
    notifyListeners();
  }

  /// [address] was typed or came from the download page. Checked before it is kept.
  Future<void> connect(String address) async {
    var a = address.trim().replaceAll(RegExp(r'/+$'), '');
    if (!a.contains('://')) a = 'https://$a';
    final uri = Uri.tryParse(a);
    if (uri == null || uri.host.isEmpty) throw const Problem('BAD_ADDRESS');
    final before = (server, config);
    if (token != null) await signOut(); // the key of one server is never shown to another
    server = a;
    try {
      await loadConfig();
    } on Problem {
      server = before.$1;
      config = before.$2;
      notifyListeners();
      rethrow;
    }
    await Native.save({'server': a});
    notifyListeners();
  }

  // ---------- account ----------
  Future<void> loadPlaces() async {
    places ??= ((await _call('GET', '/places', base: 'public', patient: true)) as List).cast<Json>();
    if (config == null) await loadConfig();
    notifyListeners();
  }

  Future<Json> toles(int municipality, int ward) async => await _call('GET', '/toles?municipality_id=$municipality&ward_number=$ward', base: 'public') as Json;
  Future<Json> nearestPlace(Json at) async => await _call('POST', '/nearest', body: {'lat': at['lat'], 'lng': at['lng']}) as Json;
  Future<void> askCode(String phone) => _call('POST', '/register/code', body: {'phone': phone});
  Future<void> signUp(Json form) => _enter('/signup', {...form, 'language': language});
  Future<void> signIn(String login, String password) => _enter('/login', {'login': login, 'password': password});
  Future<void> resetPassword(String phone, String code, String password) => _enter('/password/reset', {'phone': phone, 'code': code, 'password': password});

  Future<void> _enter(String path, Json form) async {
    final answer = await _call('POST', path, body: {...form, 'model': model, 'app_version': version}, patient: true) as Json;
    token = answer['token'] as String;
    await Native.save({'server': server!, 'token': token!, 'language': language});
    await Native.start();
    if (config == null) await loadConfig().catchError((Object _) {});
    final firebase = config?['firebase'];
    if (firebase != null) unawaited(Native.firebase(jsonEncode(firebase)));
    await refresh();
  }

  Json get me => (home?['me'] as Json?) ?? const {};
  Json get ward => (home?['ward'] as Json?) ?? const {};

  /// The office of the ward uses Suniyo, so it can send alerts and help.
  bool get wardJoined => (ward['status'] ?? 'approved') == 'approved';

  /// "Rajapur 4, Purano Ghat"
  String get address {
    final m = (home?['place'] as Json?)?['municipality'];
    final area = name(me, 'area'), tole = area.isNotEmpty ? area : '${me['tole'] ?? ''}';
    return ['${m == null ? name(ward) : name(m)}${m == null || ward['ward_number'] == null ? '' : ' ${ward['ward_number']}'}', if (tole.isNotEmpty) tole].join(', ');
  }

  Future<void> saveProfile(Json form) async {
    await _call('PATCH', '/profile', body: form);
    await refresh();
  }

  Future<void> savePlace(Json place) async {
    await _call('PUT', '/place', body: place);
    await refresh();
  }

  Future<void> savePassword(String old, String next) async {
    await _call('POST', '/password', body: {'old': old, 'new': next});
    await refresh();
  }

  Future<void> sendKyc({required String type, required String number, required Uint8List front, Uint8List? back}) async {
    Json image(Uint8List b) => {'mime': 'image/jpeg', 'data': base64Encode(b)};
    await _call('POST', '/kyc', patient: true, body: {'id_type': type, 'id_number': number, 'consent': true, 'front': image(front), 'back': back == null ? null : image(back)});
    await refresh();
  }

  Future<void> savePhoto(Uint8List jpeg) async {
    await _call('PUT', '/photo', patient: true, body: {'data': base64Encode(jpeg)});
    photo = jpeg;
    notifyListeners();
  }

  Future<void> _loadPhoto() async {
    final at = me['photo_at'] as String?;
    if (at == _photoAt) return;
    if (at == null) {
      photo = null;
    } else {
      try {
        final r = await http.get(Uri.parse('$server/api/app/photo'), headers: {'Authorization': 'Bearer $token'}).timeout(const Duration(seconds: 30));
        if (r.statusCode != 200) return;
        photo = r.bodyBytes;
      } on Exception {
        return; // next time
      }
    }
    _photoAt = at;
    notifyListeners();
  }

  Future<void> setLanguage(String l) async {
    language = l;
    notifyListeners();
    await Native.save({'language': l});
    if (token != null) unawaited(saveProfile({'language': l}).catchError((Object _) {}));
  }

  Future<void> setTheme(String t) async {
    theme = t;
    notifyListeners();
    await Native.save({'theme': t});
  }

  Future<void> introDone() async {
    intro = true;
    notifyListeners();
    await Native.save({'intro': 'seen'});
  }

  Future<void> signOut() async {
    await Native.signOut();
    token = null;
    home = null;
    photo = null;
    _photoAt = null;
    waitingHelp = [];
    notifyListeners();
  }

  Future<void> deleteMe() async {
    await _call('DELETE', '/me');
    home = null;
    await signOut();
  }

  // ---------- alerts ----------
  Json? alert(String id) => (home?['alerts'] as List?)?.cast<Json>().where((a) => a['id'] == id).firstOrNull;
  bool isActive(Json a) => a['cancelled_at'] == null && DateTime.parse(a['expires_at'] as String).isAfter(DateTime.now());
  List<Json> get activeAlerts => [...?(home?['alerts'] as List?)?.cast<Json>().where((a) => isActive(a) && a['level'] != 'info')];

  /// Shown as answered at once. The Android side keeps it until the ward has it.
  Future<bool> reply(String id, String reply) async {
    alert(id)?['reply'] = reply;
    notifyListeners();
    final sent = await Native.reply(id, reply);
    unawaited(refresh());
    return sent;
  }

  // ---------- help ----------
  List<Json> get help => [...waitingHelp, ...?(home?['help'] as List?)?.cast<Json>().where((h) => !waitingHelp.any((w) => w['id'] == h['id']))];

  /// Saved on the phone first, then sent. The id is made once, so sending again never counts twice.
  Future<bool> askHelp({required String kind, required int people, required String note, Json? place, Future<Json?>? later}) async {
    final id = _uuid();
    waitingHelp = [
      {'id': id, 'kind': kind, 'people_count': people, 'note': note, ...?place, 'alert_id': activeAlerts.firstOrNull?['id'], 'status': 'waiting', 'created_at': DateTime.now().toUtc().toIso8601String()},
      ...waitingHelp,
    ];
    await _keepWaiting();
    if (later != null) unawaited(later.then((p) async { if (p != null) await addPlace(id, p); }));
    await refresh();
    return !waitingHelp.any((h) => h['id'] == id);
  }

  /// Where the phone is now: {lat, lng, accuracy, place_at}, or {problem}. Read only for a help request.
  Future<Json> findPlace() async {
    Json? p;
    try { p = await Native.place(); } on Exception { p = null; }
    if (p?['lat'] == null) return {'problem': p?['problem'] ?? 'none'};
    final at = DateTime.now().subtract(Duration(seconds: (p!['age'] as num).round()));
    return {'lat': p['lat'], 'lng': p['lng'], 'accuracy': p['accuracy'], 'place_at': at.toUtc().toIso8601String()};
  }

  /// The place of a request that was already written, sent or not. The server changes nothing but the place.
  Future<void> addPlace(String id, Json place) async {
    final h = help.where((h) => h['id'] == id).firstOrNull ?? _sending;
    if (h == null || h['id'] != id) return;
    waitingHelp = [{...h, ...place}, ...waitingHelp.where((x) => x['id'] != id)];
    await _keepWaiting();
    await refresh();
  }
  Json? _sending;

  Future<void> _sendWaitingHelp() async {
    for (final h in [...waitingHelp.reversed]) {
      try {
        final at = h['place_at'] == null ? null : DateTime.now().difference(DateTime.parse(h['place_at'] as String)).inSeconds;
        _sending = h;
        await _call('POST', '/help', body: {for (final k in ['id', 'kind', 'people_count', 'note', 'lat', 'lng', 'accuracy', 'alert_id']) k: h[k], 'place_age': at == null ? null : max(0, at)});
      } on Problem catch (p) {
        if (p.code != 'CHECK_INPUT' && p.code != 'WARD_NOT_JOINED') rethrow; // keep it for later
      }
      waitingHelp = waitingHelp.where((x) => !identical(x, h)).toList(); // one that got its place meanwhile stays, and goes again
      await _keepWaiting();
    }
  }

  Future<void> _keepWaiting() => Native.save({'waiting_help': jsonEncode(waitingHelp)});
  Future<void> helpAnswer(String id, bool received) async {
    await _call('POST', '/help/$id/received', body: {'received': received});
    await refresh();
  }

  Future<void> writeToWard(String id, String text) async {
    await _call('POST', '/help/$id/messages', body: {'body': text});
    await refresh();
  }

  Future<void> cancelHelp(String id) async {
    await _call('POST', '/help/$id/cancel');
    await refresh();
  }

  String problem(Object e) => switch (e is Problem ? e.code : '') {
    'NO_NETWORK' => t('इन्टरनेट वा सर्भरसँग सम्पर्क भएन। फेरि प्रयास गर्नुहोस्।', 'Could not reach the server. Check the internet and try again.'),
    'BAD_ADDRESS' => t('यो ठेगाना मिलेन।', 'This address is not right.'),
    'WRONG_CODE' => t('कोड मिलेन। फेरि हेर्नुहोस्।', 'The code is not right. Look again.'),
    'PHONE_ALREADY_REGISTERED' => t('यो नम्बर वडामा दर्ता छ। वडा कार्यालयबाट 6 अंकको कोड लिएर हाल्नुहोस्।', 'The ward already knows this number. Ask the ward office for a 6-digit code.'),
    'HAS_ACCOUNT' => t('यो नम्बरको खाता छ। लगइन गर्नुहोस्।', 'This number already has an account. Sign in.'),
    'EMAIL_TAKEN' => t('यो इमेल अर्को खातामा छ।', 'This email is used by another account.'),
    'WRONG_LOGIN' => t('नम्बर वा पासवर्ड मिलेन।', 'The number or password is not right.'),
    'WARD_NOT_JOINED' => t('तपाईंको वडा अझै जोडिएको छैन। 100 वा 102 मा फोन गर्नुहोस्।', 'Your ward has not joined yet. Call 100 or 102.'),
    'BAD_DOCUMENT' || 'DOCUMENT_TOO_LARGE' => t('फोटो मिलेन। फेरि खिच्नुहोस्।', 'The photo did not work. Take it again.'),
    'WAIT_A_MINUTE' || 'TOO_MANY' => t('एक मिनेटपछि फेरि गर्नुहोस्।', 'Wait a minute, then try again.'),
    'CHECK_INPUT' => t('भरेको कुरा फेरि हेर्नुहोस्।', 'Check what you filled in.'),
    'ALREADY_CHANGED' => t('यो वडाले बदलिसक्यो।', 'The ward already changed this.'),
    _ => t('भएन। फेरि प्रयास गर्नुहोस्।', 'That did not work. Try again.'),
  };

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }
}

String _uuid() {
  final r = Random.secure();
  final b = List.generate(16, (_) => r.nextInt(256));
  b[6] = b[6] & 0x0f | 0x40;
  b[8] = b[8] & 0x3f | 0x80;
  final h = b.map((x) => x.toRadixString(16).padLeft(2, '0')).join();
  return '${h.substring(0, 8)}-${h.substring(8, 12)}-${h.substring(12, 16)}-${h.substring(16, 20)}-${h.substring(20)}';
}

final app = AppState();
