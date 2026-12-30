import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:suniyo/home.dart';
import 'package:suniyo/state.dart';

Json alert(String level) => {'id': 'a1', 'level': level, 'practice': true, 'title_ne': 'नदी बढ्दैछ', 'title_en': 'River rising', 'body_ne': 'अग्लो ठाउँमा जानुहोस्', 'body_en': 'Go to high ground', 'has_voice': false,
  'created_at': DateTime.now().toUtc().toIso8601String(), 'expires_at': DateTime.now().toUtc().add(const Duration(hours: 1)).toIso8601String(), 'cancelled_at': null, 'seen_at': null, 'reply': null};
Json home([List<Json> alerts = const []]) => {
  'ward': {'name_ne': 'नमुना वडा', 'name_en': 'Sample Ward', 'risk_level': 'normal', 'risk': <String, dynamic>{}, 'forecast': null},
  'me': {'name': 'Tester', 'area_ne': 'नयाँ बस्ती', 'area_en': 'Naya Basti'}, 'rivers': <Json>[], 'alerts': alerts, 'help': <Json>[], 'shelters': <Json>[], 'contacts': <Json>[],
};

void main() {
  final calls = <MethodCall>[];
  String? offered;
  String version(int code) => jsonEncode({'code': code, 'version': '1.$code.0', 'notes_ne': 'नयाँ', 'notes_en': 'What is new', 'size': 5});

  setUp(() {
    calls.clear();
    TestWidgetsFlutterBinding.ensureInitialized().defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('suniyo/native'), (call) async {
      calls.add(call);
      return switch (call.method) { 'update' => offered, _ => null };
    });
    app..language = 'en'..updating = null..version = '1.2.0'..build = 2..offline = false..home = home();
  });
  const title = 'A new version of the app is ready';
  Future<void> open(WidgetTester t) async {
    await app.askUpdate();
    await t.binding.setSurfaceSize(const Size(420, 1400));
    await t.pumpWidget(MaterialApp(home: Scaffold(body: HomeTab(onHelp: () {}, onMe: () {}))));
    await t.pump();
  }

  testWidgets('a newer version is shown, and the button downloads it inside the app', (t) async {
    offered = version(3);
    await open(t);
    expect(find.text(title), findsOneWidget);
    expect(find.text('You have 1.2.0. The new one is 1.3.0.'), findsOneWidget);
    await t.tap(find.text('Update'));
    expect(calls.last.method, 'download');
    app.setUpdating({'state': 'download', 'done': 0.42}); // the card on the screen must follow, without being opened again
    await t.pump();
    expect(find.text('Downloading… 42%'), findsOneWidget);
    app.setUpdating({'state': 'allow'}); // the card on the screen must follow, without being opened again
    await t.pump();
    await t.tap(find.text('Give permission'));
    expect(calls.last.method, 'allow_install');
  });
  testWidgets('the same version, an older one, or none shows nothing', (t) async {
    for (final o in [version(2), version(1), null]) {
      offered = o;
      await open(t);
      expect(find.text(title), findsNothing, reason: '$o');
    }
  });
  testWidgets('never beside an active alert, and not without network', (t) async {
    offered = version(3);
    app.home = home([alert('danger')]);
    await open(t);
    expect(find.text(title), findsNothing);
    app..home = home()..offline = true;
    await open(t);
    expect(find.text(title), findsNothing);
  });
  testWidgets('"Later" hides this version, and the next one is shown again', (t) async {
    offered = version(3);
    await open(t);
    await t.tap(find.text('Later'));
    await t.pump();
    expect(find.text(title), findsNothing);
    expect(app.update, isNotNull); // still offered on the Me screen
    expect(calls.last.arguments, 3);
    offered = version(4);
    await open(t);
    expect(find.text(title), findsOneWidget);
  });
}
