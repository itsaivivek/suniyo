import 'dart:convert';

import 'package:flutter/services.dart';

/// The Android side: connection in the background, siren, notifications, voice, place.
abstract final class Native {
  static const _channel = MethodChannel('suniyo/native');
  static final Stream<Map<String, dynamic>> events =
      const EventChannel('suniyo/events').receiveBroadcastStream().map((e) => jsonDecode(e as String) as Map<String, dynamic>);

  static Future<Map<String, dynamic>> load() async => (await _channel.invokeMapMethod<String, dynamic>('load'))!;
  static Future<void> save(Map<String, String> values) => _channel.invokeMethod('save', values);
  static Future<void> firebase(String? client) => _channel.invokeMethod('firebase', client);
  static Future<void> start() => _channel.invokeMethod('start');
  static Future<void> signOut() => _channel.invokeMethod('sign_out');
  static Future<Map<String, bool>> permissions() async => (await _channel.invokeMapMethod<String, bool>('permissions'))!;
  static Future<void> allow(String what) => _channel.invokeMethod('allow', what);

  /// True when it reached the ward now. False: it is kept and goes when there is network.
  static Future<bool> reply(String id, String reply) async => (await _channel.invokeMethod<bool>('reply', {'id': id, 'reply': reply}))!;

  /// The newest app the server offers, as text, or null. Asks the server at most twice an hour.
  static Future<String?> update() => _channel.invokeMethod<String>('update');
  static Future<void> updateLater(int code) => _channel.invokeMethod('update_later', code);

  /// Downloads the new app and hands it to Android. How far it is comes as "update" events.
  static Future<void> download() => _channel.invokeMethod('download');
  static Future<void> allowInstall() => _channel.invokeMethod('allow_install');

  /// A photo as JPEG, upright and at most [size] pixels, or null when the person went back.
  static Future<Uint8List?> photo({required bool camera, int size = 1600}) => _channel.invokeMethod<Uint8List>('photo', {'camera': camera, 'size': size});

  /// Ends the siren or the warning sound. The ward's voice follows, if there is one.
  static Future<void> quiet() => _channel.invokeMethod('quiet');
  static Future<void> silence() => _channel.invokeMethod('silence');

  /// 'sound', 'voice' or null.
  static Future<String?> sound() => _channel.invokeMethod<String>('sound');
  static Future<void> lockAgain() => _channel.invokeMethod('lock_again');
  static Future<void> test() => _channel.invokeMethod('test');
  static Future<bool> voice(String alertId) async => (await _channel.invokeMethod<bool>('voice', alertId))!;
  static Future<bool> speak(String text, String language) async => (await _channel.invokeMethod<bool>('speak', {'text': text, 'language': language}))!;
  static Future<void> hush() => _channel.invokeMethod('hush');
  static Future<void> dial(String phone) => _channel.invokeMethod('dial', phone);
  static Future<void> sms(String phone, String text) => _channel.invokeMethod('sms', {'phone': phone, 'text': text});
  static Future<void> map(double lat, double lng, String name) => _channel.invokeMethod('map', {'lat': lat, 'lng': lng, 'name': name});
  static Future<bool> openUrl(String url) async => (await _channel.invokeMethod<bool>('open_url', url))!;

  /// {lat, lng, accuracy in metres, age in seconds}, or {problem: refused | off | none}. Can take 25 seconds.
  static Future<Map<String, dynamic>?> place() => _channel.invokeMapMethod<String, dynamic>('place');
}
