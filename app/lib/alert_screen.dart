import 'dart:async';

import 'package:material_ui/material_ui.dart';

import 'glass.dart';
import 'native.dart';
import 'state.dart';

const levelWords = {'info': ('जानकारी', 'Information'), 'watch': ('तयार रहनुहोस्', 'Get ready'), 'warning': ('चेतावनी', 'Warning'), 'danger': ('खतरा', 'Danger')};
String practiceWord() => app.t('अभ्यास', 'Practice');

/// The alert on the home screen: what to do, and the two answers the ward waits for.
class ActiveAlert extends StatelessWidget {
  const ActiveAlert(this.a, {super.key});
  final Json a;
  @override
  Widget build(BuildContext context) {
    final (ne, en) = levelWords[a['level']]!;
    const white = TextStyle(color: Colors.white);
    return Glass(
      color: Look.fill(a['level'] as String).withValues(alpha: 0.94),
      onTap: () => app.openAlert.value = a['id'] as String,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [Icon(riskIcon(a['level'] as String), color: Colors.white), const SizedBox(width: 8), Expanded(child: Text('${app.t(ne, en)}${a['practice'] == true ? ' (${practiceWord()})' : ''}', style: white.copyWith(fontWeight: FontWeight.w700))), Text(when(a['created_at'] as String), style: white.copyWith(fontSize: 14))]),
        const SizedBox(height: 8),
        Text(app.name(a, 'title'), style: Theme.of(context).textTheme.headlineSmall?.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
        const SizedBox(height: 4),
        Text(app.name(a, 'body'), style: white),
        const SizedBox(height: 14),
        Answers(a),
      ]),
    );
  }
}

class Answers extends StatelessWidget {
  const Answers(this.a, {super.key});
  final Json a;
  Future<void> _answer(BuildContext context, String reply) async {
    final sent = await app.reply(a['id'] as String, reply);
    if (context.mounted && !sent) tell(context, app.t('फोनमा सुरक्षित छ। नेटवर्क आएपछि वडालाई जान्छ।', 'Saved on this phone. It goes to the ward when there is network.'));
  }

  @override
  Widget build(BuildContext context) {
    final reply = a['reply'];
    if (reply != null) {
      return Row(children: [
        const Icon(Icons.check_circle_rounded, color: Colors.white), const SizedBox(width: 8),
        Expanded(child: Text(reply == 'safe' ? app.t('तपाईंले “सुरक्षित छु” भन्नुभयो', 'You said you are safe') : app.t('वडालाई भनियो: मद्दत चाहियो। “मद्दत” मा गएर के चाहियो लेख्नुहोस्।', 'The ward knows you need help. Open “Help” and say what you need.'), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700))),
        TextButton(style: TextButton.styleFrom(foregroundColor: Colors.white, minimumSize: const Size(48, 48)), onPressed: () => _answer(context, reply == 'safe' ? 'need_help' : 'safe'), child: Text(reply == 'safe' ? app.t('मद्दत चाहियो', 'Need help') : app.t('अब सुरक्षित', 'Now safe'), style: const TextStyle(decoration: TextDecoration.underline, decorationColor: Colors.white))),
      ]);
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      BigButton(app.t('म सुरक्षित छु', 'I am safe'), icon: Icons.check_rounded, color: Colors.white, ink: const Color(0xFF10222E), onPressed: () => _answer(context, 'safe')),
      const SizedBox(height: 10),
      BigButton(app.t('मद्दत चाहियो', 'I need help'), icon: Icons.sos_rounded, color: const Color(0xFF10222E), onPressed: () => _answer(context, 'need_help')),
    ]);
  }
}

/// Full screen, also over the lock screen for a danger alert.
class AlertScreen extends StatefulWidget {
  const AlertScreen({super.key, required this.id});
  final String id;
  @override
  State<AlertScreen> createState() => _AlertScreenState();
}

class _AlertScreenState extends State<AlertScreen> {
  String? sound; // 'sound': siren or warning. 'voice': the ward speaks
  bool steady = false; // no answers in the first second: a finger may already be on its way to something else
  Timer? _watch;
  @override
  void initState() {
    super.initState();
    unawaited(Native.reply(widget.id, 'seen'));
    if (app.alert(widget.id) == null) unawaited(app.refresh());
    _look();
    _watch = Timer.periodic(const Duration(seconds: 1), (_) => _look());
  }

  Future<void> _look() async {
    final on = await Native.sound();
    final now = (_watch?.tick ?? 0) >= 1;
    if (mounted && (on != sound || now != steady)) setState(() { sound = on; steady = now; });
  }

  @override
  void dispose() {
    _watch?.cancel();
    Native.hush();
    super.dispose();
  }

  Future<void> _listen(Json a) async {
    setState(() => sound = null);
    if (a['has_voice'] == true && await Native.voice(widget.id)) return;
    if (!mounted) return;
    final ok = await Native.speak('${app.name(a, 'title')}। ${app.name(a, 'body')}', app.language);
    if (!ok && mounted) tell(context, app.t('यो फोनमा नेपाली आवाज छैन।', 'This phone has no voice for this language.'));
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: app, builder: (context, _) {
    final a = app.alert(widget.id);
    final level = a?['level'] as String?;
    final text = Theme.of(context).textTheme;
    const white = TextStyle(color: Colors.white, fontSize: 18, height: 1.5);
    final outlined = OutlinedButton.styleFrom(foregroundColor: Colors.white, side: const BorderSide(color: Colors.white70), minimumSize: const Size.fromHeight(54), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)), textStyle: text.titleMedium?.copyWith(fontWeight: FontWeight.w700));
    return Scaffold(
      backgroundColor: a == null ? const Color(0xFFB91C1C) : Look.fill(level),
      body: SafeArea(
        child: a == null
            ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [const CircularProgressIndicator(color: Colors.white), const SizedBox(height: 16), Text(app.t('सूचना खुल्दैछ…', 'Opening the alert…'), style: white), TextButton(onPressed: () => Navigator.pop(context), child: Text(app.t('बन्द गर्नुहोस्', 'Close'), style: white))]))
            : ListView(padding: const EdgeInsets.fromLTRB(22, 8, 22, 24), children: [
                Row(children: [Expanded(child: Text('${app.name(app.home!['ward'] as Json)}, ${when(a['created_at'] as String)}', style: white.copyWith(fontSize: 15))), IconButton(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.close_rounded, color: Colors.white, size: 28), tooltip: app.t('बन्द गर्नुहोस्', 'Close'))]),
                if (a['practice'] == true) Container(margin: const EdgeInsets.symmetric(vertical: 10), padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10), decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)), child: Text(app.t('यो अभ्यास हो। साँचो खतरा होइन।', 'This is practice. There is no real danger.'), style: const TextStyle(color: Color(0xFF10222E), fontWeight: FontWeight.w800, fontSize: 17))),
                const SizedBox(height: 14),
                Icon(riskIcon(level), size: 68, color: Colors.white),
                const SizedBox(height: 14),
                Semantics(liveRegion: true, child: Text(app.name(a, 'title'), style: text.displaySmall?.copyWith(color: Colors.white, fontWeight: FontWeight.w800, height: 1.25))),
                const SizedBox(height: 12),
                Text(app.name(a, 'body'), style: white.copyWith(fontSize: 20)),
                const SizedBox(height: 22),
                if (!app.isActive(a)) Text(a['cancelled_at'] != null ? app.t('वडाले यो सूचना रोकिसक्यो।', 'The ward has stopped this alert.') : app.t('यो सूचनाको समय सकियो।', 'This alert has expired.'), style: white.copyWith(fontWeight: FontWeight.w800)) else IgnorePointer(ignoring: !steady, child: Answers(a)),
                const SizedBox(height: 18),
                if (sound == 'sound') Padding(padding: const EdgeInsets.only(bottom: 10), child: OutlinedButton.icon(style: outlined, onPressed: () { Native.quiet(); _look(); }, icon: const Icon(Icons.volume_off_rounded), label: Text(a['has_voice'] == true ? app.t('आवाज रोकेर वडाको कुरा सुन्नुहोस्', 'Stop the sound and hear the ward') : app.t('आवाज बन्द गर्नुहोस्', 'Stop the sound')))),
                if (sound == 'voice') OutlinedButton.icon(style: outlined, onPressed: () { Native.silence(); setState(() => sound = null); }, icon: const Icon(Icons.stop_circle_outlined), label: Text(app.t('वडा बोल्दैछ। रोक्नुहोस्', 'The ward is speaking. Stop')))
                else OutlinedButton.icon(style: outlined, onPressed: () => _listen(a), icon: const Icon(Icons.volume_up_rounded), label: Text(a['has_voice'] == true ? app.t('वडाको आवाज सुन्नुहोस्', 'Listen to the ward') : app.t('सुन्नुहोस्', 'Listen'))),
                if (level == 'danger' || level == 'warning') ...[
                  const SizedBox(height: 22),
                  Text(app.t('सुरक्षित ठाउँ', 'Safe places'), style: white.copyWith(fontWeight: FontWeight.w800)),
                  for (final s in (app.home!['shelters'] as List).cast<Json>()) Padding(padding: const EdgeInsets.only(top: 10), child: OutlinedButton.icon(style: outlined, onPressed: s['lat'] == null ? null : () => Native.map((s['lat'] as num).toDouble(), (s['lng'] as num).toDouble(), app.name(s)), icon: const Icon(Icons.place_outlined), label: Text(app.name(s)))),
                ],
              ]),
      ),
    );
  });
}

class AlertsTab extends LiveTab {
  const AlertsTab({super.key});
  @override
  Widget show(BuildContext context) {
    final look = Look.of(context);
    final list = (app.home!['alerts'] as List).cast<Json>();
    return RefreshIndicator(
      onRefresh: app.refresh,
      child: ListView(padding: const EdgeInsets.fromLTRB(16, 10, 16, 130), children: [
        Text(app.t('वडाका सूचना', 'Alerts from the ward'), style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800)), const SizedBox(height: 14),
        if (list.isEmpty) Glass(child: Text(app.t('अहिलेसम्म कुनै सूचना आएको छैन। आएपछि फोनले घण्टी बजाउँछ।', 'No alerts yet. The phone will ring when one comes.'))),
        for (final a in list) Padding(padding: const EdgeInsets.only(bottom: 12), child: Glass(
          onTap: () => app.openAlert.value = a['id'] as String,
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(riskIcon(a['level'] as String), color: look.risk(a['level'] as String), size: 28), const SizedBox(width: 12),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(app.name(a, 'title'), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 17)),
              Text(app.name(a, 'body'), maxLines: 2, overflow: TextOverflow.ellipsis),
              Text([when(a['created_at'] as String), if (a['practice'] == true) practiceWord(), if (a['cancelled_at'] != null) app.t('रोकियो', 'stopped'), if (a['reply'] == 'safe') app.t('सुरक्षित भन्नुभयो', 'you said safe'), if (a['reply'] == 'need_help') app.t('मद्दत माग्नुभयो', 'you asked for help')].join(', '), style: TextStyle(fontSize: 14, color: look.soft)),
            ])),
          ]),
        )),
      ]),
    );
  }
}
