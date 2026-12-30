import 'dart:convert';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:suniyo/main.dart';
import 'package:suniyo/me.dart';
import 'package:suniyo/state.dart';

/// Made-up person. A small pretend server answers like the real one.
void main() {
  final posted = <(String, Json)>[];
  Json me = {}, ward = {};
  final places = [{'id': 5, 'name_ne': 'लुम्बिनी', 'name_en': 'Lumbini', 'districts': [{'id': 58, 'name_ne': 'बर्दिया', 'name_en': 'Bardiya', 'municipalities': [{'id': 1, 'name_ne': 'राजापुर', 'name_en': 'Rajapur', 'wards': [1, 2, 3]}]}]}];

  setUp(() {
    posted.clear();
    TestWidgetsFlutterBinding.ensureInitialized().defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('suniyo/native'), (call) async => null);
    me = {'name': 'Tester', 'phone': '+9779800000001', 'members': 2, 'special': <String>[], 'household': <Json>[], 'has_password': true, 'verification_status': 'unverified', 'tole': 'Naya Tole'};
    ward = {'name_ne': 'राजापुर वडा 3', 'name_en': 'Rajapur Ward 3', 'ward_number': 3, 'status': 'approved', 'risk_level': 'normal', 'risk': <String, dynamic>{}, 'forecast': null};
    app..language = 'ne'..theme = 'light'..ready = true..intro = false..token = null..home = null..places = null..config = null..offline = false..server = 'https://ward.test'..waitingHelp = [];
  });
  Json home() => {'me': me, 'ward': ward, 'place': {'province': places[0], 'district': (places[0]['districts']! as List)[0], 'municipality': {'id': 1, 'name_ne': 'राजापुर', 'name_en': 'Rajapur'}}, 'rivers': <Json>[], 'alerts': <Json>[], 'help': <Json>[], 'shelters': <Json>[], 'contacts': [{'name_ne': 'प्रहरी', 'name_en': 'Police', 'phone': '100'}]};
  final server = MockClient((r) async {
    final path = r.url.path;
    if (r.method != 'GET') posted.add((path, jsonDecode(r.body) as Json));
    final answer = switch (path) {
      '/api/public/places' => places, '/api/public/toles' => {'joined': true, 'areas': [{'id': 'a1', 'name_ne': 'नयाँ बस्ती', 'name_en': 'Naya Basti'}]},
      '/api/app/config' => {'verify_phone': false}, '/api/app/signup' || '/api/app/login' => {'token': 'x'}, '/api/app/home' => home(), _ => {'ok': true},
    };
    return http.Response(jsonEncode(answer), 200, headers: {'content-type': 'application/json; charset=utf-8'});
  });
  Future<void> settle(WidgetTester t) async { for (var i = 0; i < 15; i++) { await t.pump(const Duration(milliseconds: 100)); } }
  Future<void> run(WidgetTester t, Future<void> Function() body, {Size size = const Size(400, 1500)}) => http.runWithClient(() async {
    await t.binding.setSurfaceSize(size);
    await t.pumpWidget(const SuniyoApp());
    await settle(t);
    await body();
  }, () => server);

  testWidgets('three pages, a swipe to the login, and the language changes at once everywhere', (t) => run(t, () async {
    expect(find.text('बाढी आउनुअघि खबर'), findsOneWidget);
    await t.tap(find.text('English'));
    await settle(t);
    expect(find.text('A warning before the flood'), findsOneWidget);
    for (var i = 0; i < 3; i++) { await t.fling(find.byType(PageView), const Offset(-300, 0), 1200); await settle(t); }
    expect(find.text('Create a new account'), findsOneWidget);
    await t.tap(find.text('नेपाली'));
    await settle(t);
    expect(find.text('नयाँ खाता खोल्नुहोस्'), findsOneWidget); // stayed English before
  }));

  testWidgets('a new account: person, then province down to tole', (t) => run(t, () async {
    app..intro = true..language = 'en';
    await app.setTheme('dark');
    await settle(t);
    await t.tap(find.text('Create a new account')); await settle(t);
    await t.tap(find.text('Next')); await settle(t);
    expect(find.text('Write your name.'), findsOneWidget);
    for (final (label, text) in [('Your name', 'Tester'), ('Mobile number', '9800000001'), ('New password', 'secret')]) { await t.enterText(find.widgetWithText(TextField, label), text); }
    await t.tap(find.text('Next')); await settle(t);
    for (final (row, choice) in [('Province', 'Lumbini'), ('District', 'Bardiya'), ('Municipality', 'Rajapur'), ('Ward number', 'Ward 3')]) {
      await t.tap(find.text(row)); await settle(t);
      await t.tap(find.text(choice).last); await settle(t);
    }
    await t.tap(find.text('Naya Basti')); await settle(t);
    await t.tap(find.text('Create the account')); await settle(t);
    final (path, body) = posted.firstWhere((p) => p.$1.endsWith('signup'));
    expect([path, body['phone'], body['municipality_id'], body['ward_number'], body['area_id']], ['/api/app/signup', '9800000001', 1, 3, 'a1']);
    expect(find.text('Namaste, Tester'), findsOneWidget);
    expect(find.text('Rajapur 3, Naya Tole'), findsWidgets);
  }));

  testWidgets('all tabs fit a small phone with large letters, in both languages and looks', (t) => run(t, () async {
    t.platformDispatcher.textScaleFactorTestValue = 1.3;
    addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
    app..intro = true..token = 'x'..home = home();
    for (final (language, theme) in [('ne', 'light'), ('en', 'dark')]) {
      await app.setLanguage(language); await app.setTheme(theme); await settle(t);
      for (final icon in [Icons.notifications_none_rounded, Icons.volunteer_activism_outlined, Icons.person_outline_rounded, Icons.home_outlined]) { await t.tap(find.byIcon(icon).last); await settle(t); }
    }
    expect(t.takeException(), isNull);
  }, size: const Size(340, 640)));

  testWidgets('who lives at home goes to the ward, and a ward that has not joined says to call', (t) => run(t, () async {
    ward['status'] = 'open';
    app..intro = true..language = 'en'..token = 'x'..home = home();
    await app.setTheme('light'); await settle(t);
    await t.tap(find.byIcon(Icons.volunteer_activism_outlined).last); await settle(t);
    await t.tap(find.text('Rescue')); await settle(t);
    expect(find.text('Please call'), findsOneWidget);
    await t.tap(find.text('Close')); await settle(t);
    final context = t.element(find.byType(Shell));
    openSub(context); await settle(t);
    await t.tap(find.text('Add a person')); await settle(t);
    await t.enterText(find.widgetWithText(TextField, 'Name or relation (like Mother)'), 'Mother');
    await t.enterText(find.widgetWithText(TextField, 'Age'), '70');
    await t.tap(find.text('Elderly').last); await settle(t);
    await t.tap(find.text('Done')); await settle(t);
    await t.tap(find.text('Save')); await settle(t);
    final saved = posted.last.$2;
    expect(saved['household'], [{'name': 'Mother', 'age': 70, 'special': ['elderly']}]);
    expect(saved['special'], ['elderly']);
  }));
}
void openSub(BuildContext c) => Navigator.push(c, MaterialPageRoute<void>(builder: (_) => const HouseholdPage()));
