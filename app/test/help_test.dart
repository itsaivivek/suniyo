import 'dart:async';
import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:suniyo/help.dart';
import 'package:suniyo/state.dart';

/// Made-up places. A small pretend server keeps the help requests like the real one.
void main() {
  final calls = <MethodCall>[];
  late Completer<Map<String, Object>> gps;
  late bool network;
  late List<Json> posted;
  late Map<String, Json> kept;
  final fix = <String, Object>{'lat': 28.5, 'lng': 81.1, 'accuracy': 12.0, 'age': 3.0};

  setUp(() {
    calls.clear(); network = true; posted = []; kept = {};
    TestWidgetsFlutterBinding.ensureInitialized().defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('suniyo/native'), (call) async {
      calls.add(call);
      return call.method == 'place' ? gps.future : null;
    });
    app..language = 'en'..offline = false..token = 'x'..server = 'https://ward.test'..waitingHelp = []
      ..home = {'ward': {'phone': '100'}, 'me': {'name': 'Tester', 'members': 4, 'area_ne': 'नयाँ बस्ती', 'area_en': 'Naya Basti'}, 'alerts': <Json>[], 'help': <Json>[]};
  });
  MockClient server() => MockClient((r) async {
    if (!network) throw http.ClientException('no network');
    if (r.method == 'POST') {
      final b = jsonDecode(r.body) as Json;
      posted.add(b);
      kept[b['id'] as String] = {...b, 'status': 'new', 'not_received': 0, 'created_at': DateTime.now().toUtc().toIso8601String()};
    }
    return http.Response(jsonEncode(r.method == 'POST' ? {'ok': true} : {...app.home!, 'help': kept.values.toList()}), 200, headers: {'content-type': 'application/json; charset=utf-8'});
  });
  Future<void> run(WidgetTester t, Future<void> Function() body) => http.runWithClient(() async {
    gps = Completer(); // made here, so that it runs on the clock of the test
    await t.binding.setSurfaceSize(const Size(420, 1400));
    await t.pumpWidget(MaterialApp(home: Scaffold(body: Builder(builder: (c) => TextButton(onPressed: () => showModalBottomSheet<void>(context: c, isScrollControlled: true, builder: (_) => const HelpForm(kind: 'rescue')), child: const Text('open'))))));
    await t.tap(find.text('open'));
    await t.pump(); await t.pump(const Duration(seconds: 1));
    await body();
  }, server);
  Future<void> settle(WidgetTester t) async { for (var i = 0; i < 12; i++) { await t.pump(const Duration(milliseconds: 100)); } }
  Future<void> send(WidgetTester t) async { await t.tap(find.text('Send to the ward')); await settle(t); }

  testWidgets('the place is looked for by itself and goes with the request', (t) => run(t, () async {
    expect(calls.where((c) => c.method == 'place').length, 1); // nobody pressed anything
    expect(find.text('Finding where you are…'), findsOneWidget);
    gps.complete(fix);
    await t.pump(); await t.pump();
    expect(find.text('Where you are now goes with it'), findsOneWidget);
    expect(find.textContaining('within about 12 m'), findsOneWidget);
    await send(t);
    expect([posted.single['lat'], posted.single['lng'], posted.single['accuracy']], [28.5, 81.1, 12.0]);
    expect(posted.single['place_age'], inInclusiveRange(2, 6));
  }));
  testWidgets('sending does not wait, and the place follows to the same request', (t) => run(t, () async {
    await send(t);
    expect(posted.single['lat'], isNull); // the ward already has it
    gps.complete(fix);
    await settle(t);
    expect(posted.length, 2);
    expect(posted[1]['id'], posted[0]['id']);
    expect([posted[1]['lat'], posted[1]['kind']], [28.5, 'rescue']);
    expect(app.waitingHelp, isEmpty);
    expect(app.help.length, 1);
  }));
  testWidgets('without network the place is kept with the request and both go later', (t) => run(t, () async {
    network = false;
    await send(t);
    gps.complete(fix);
    await settle(t);
    expect(posted, isEmpty);
    expect(app.waitingHelp.single['lat'], 28.5);
    network = true;
    unawaited(app.refresh());
    await settle(t);
    expect([posted.length, posted.single['lat']], [1, 28.5]);
  }));
  testWidgets('left out means left out, also when it is found afterwards', (t) => run(t, () async {
    await t.tap(find.text('Do not send my place'));
    await t.pump();
    await send(t);
    gps.complete(fix);
    await settle(t);
    expect([posted.length, posted.single['lat']], [1, null]);
  }));
  testWidgets('says why there is no place, and can still be sent', (t) => run(t, () async {
    gps.complete({'problem': 'off'});
    await t.pump(); await t.pump();
    expect(find.text('Location is off on this phone.'), findsOneWidget);
    await t.tap(find.text('Open settings'));
    expect(calls.last.arguments, 'place_off');
    await send(t);
    expect(posted.single['lat'], isNull);
  }));
}
