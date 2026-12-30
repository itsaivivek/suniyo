import 'dart:async';
import 'dart:convert';
import 'dart:math';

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
  String language = 'ne', model = '', version = '';
  Json? home;
  Json? config; // wards to choose from, and whether a code is sent by SMS
  int build = 0, _later = 0; // the installed version code, and the one "Later" was pressed for
  Json? _latest;
  bool ready = false, online = false, offline = false;
  Map<String, bool> permissions = const {'notifications': true, 'battery': true, 'lock_screen': true};
  List<Json> waitingHelp = [];
  final openAlert = ValueNotifier<String?>(null);
  final askConnect = ValueNotifier<String?>(null);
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
      case 'alert':
        // While the app is on the screen Android only shows a small notification, so open the danger alert here.
        if (e['level'] == 'danger' && WidgetsBinding.instance.lifecycleState == AppLifecycleState.resumed) openAlert.value = e['id'] as String;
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
  Future<dynamic> _call(String method, String path, [Json? body]) async {
    final request = http.Request(method, Uri.parse('$server/api/app$path'));
    if (token != null) request.headers['Authorization'] = 'Bearer $token';
    if (body != null) {
      request.headers['Content-Type'] = 'application/json';
      request.body = jsonEncode(body);
    }
    final http.Response answer;
    try {
      answer = await http.Response.fromStream(await request.send().timeout(const Duration(seconds: 15)));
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

  Future<void> askCode(String phone) => _call('POST', '/register/code', {'phone': phone});
  Future<String> verifyLink() async => ((await _call('POST', '/verify-link')) as Json)['url'] as String;
  Future<void> join(Json form) async {
    final answer = await _call('POST', '/register', {...form, 'language': language, 'model': model, 'app_version': version}) as Json;
    token = answer['token'] as String;
    await Native.save({'server': server!, 'token': token!, 'language': language});
    await Native.start();
    final firebase = config?['firebase'];
    if (firebase != null) unawaited(Native.firebase(jsonEncode(firebase)));
    await refresh();
  }

  Future<void> saveProfile(Json form) async {
    await _call('PATCH', '/me', {...form, 'language': language});
    await refresh();
  }

  Future<void> setLanguage(String l) async {
    language = l;
    notifyListeners();
    await Native.save({'language': l});
  }

  Future<void> signOut() async {
    await Native.signOut();
    token = null;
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
        await _call('POST', '/help', {for (final k in ['id', 'kind', 'people_count', 'note', 'lat', 'lng', 'accuracy', 'alert_id']) k: h[k], 'place_age': at == null ? null : max(0, at)});
      } on Problem catch (p) {
        if (p.code != 'CHECK_INPUT') rethrow; // keep it for later
      }
      waitingHelp = waitingHelp.where((x) => !identical(x, h)).toList(); // one that got its place meanwhile stays, and goes again
      await _keepWaiting();
    }
  }

  Future<void> _keepWaiting() => Native.save({'waiting_help': jsonEncode(waitingHelp)});
  Future<void> helpAnswer(String id, bool received) async {
    await _call('POST', '/help/$id/received', {'received': received});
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
    'PHONE_ALREADY_REGISTERED' => t('यो नम्बर पहिल्यै दर्ता छ। वेबमा पाउनुभएको 6 अंकको लिङ्क कोड हाल्नुहोस्।', 'This number is already registered. Enter the 6-digit link code from your web registration.'),
    'WAIT_A_MINUTE' || 'TOO_MANY' => t('एक मिनेटपछि फेरि गर्नुहोस्।', 'Wait a minute, then try again.'),
    'CHECK_INPUT' => t('नाम र मोबाइल नम्बर फेरि हेर्नुहोस्।', 'Check the name and mobile number.'),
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
