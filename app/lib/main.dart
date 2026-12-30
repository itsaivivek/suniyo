import 'package:material_ui/material_ui.dart';

import 'alert_screen.dart';
import 'glass.dart';
import 'help.dart';
import 'home.dart';
import 'me.dart';
import 'native.dart';
import 'scene.dart';
import 'state.dart';
import 'welcome.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  app.init();
  runApp(const SuniyoApp());
}

ThemeData _theme(Brightness b) {
  final scheme = ColorScheme.fromSeed(seedColor: const Color(0xFF0A62AB), brightness: b);
  final ink = b == Brightness.dark ? const Color(0xFFEAF3F9) : const Color(0xFF10222E);
  final base = ThemeData(colorScheme: scheme, brightness: b);
  return base.copyWith(textTheme: base.textTheme.apply(bodyColor: ink, displayColor: ink).copyWith(bodyMedium: base.textTheme.bodyMedium?.copyWith(fontSize: 16, height: 1.45, color: ink)));
}

class SuniyoApp extends StatelessWidget {
  const SuniyoApp({super.key});
  @override
  Widget build(BuildContext context) => Live((context) => MaterialApp(
    title: 'सुनियो', debugShowCheckedModeBanner: false, theme: _theme(Brightness.light), darkTheme: _theme(Brightness.dark),
    themeMode: switch (app.theme) { 'light' => ThemeMode.light, 'dark' => ThemeMode.dark, _ => ThemeMode.system },
    home: const Shell(),
  ));
}

class Shell extends StatefulWidget {
  const Shell({super.key});
  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  int tab = 0;
  bool _showing = false;
  final _alert = ValueNotifier('');

  @override
  void initState() {
    super.initState();
    app.openAlert.addListener(_openAlert);
    app.askConnect.addListener(_askConnect);
    app.openPage.addListener(_openPage);
    WidgetsBinding.instance.addPostFrameCallback((_) { _openAlert(); _askConnect(); _openPage(); });
  }

  /// A notification was pressed, or a danger alert opened the app over the lock screen.
  Future<void> _openAlert() async {
    final id = app.openAlert.value;
    if (id == null || !mounted) return;
    app.openAlert.value = null;
    _alert.value = id; // a newer alert takes the place of the one on the screen
    if (_showing) return;
    _showing = true;
    await Navigator.of(context).push(PageRouteBuilder<void>(transitionDuration: Duration.zero, pageBuilder: (_, _, _) => ValueListenableBuilder(valueListenable: _alert, builder: (_, id, _) => AlertScreen(key: ValueKey(id), id: id))));
    _showing = false;
    await Native.silence();
    await Native.lockAgain();
  }

  /// A notification about a help request or the identity was pressed.
  void _openPage() {
    final page = app.openPage.value;
    if (page == null || !mounted) return;
    app.openPage.value = null;
    Navigator.of(context).popUntil((r) => r.isFirst);
    setState(() => tab = page == 'profile' ? 3 : 2);
  }

  /// The link on the download page. A person confirms, because any web page could contain such a link.
  Future<void> _askConnect() async {
    final server = app.askConnect.value;
    if (server == null || !mounted) return;
    app.askConnect.value = null;
    if (server.replaceAll(RegExp(r'/+$'), '') == app.server && app.config != null) return;
    final yes = await showDialog<bool>(context: context, builder: (c) => AlertDialog(
      title: Text(app.t('यो वडासँग जोड्ने?', 'Connect to this ward?')),
      content: Text('${Uri.tryParse(server)?.host ?? server}\n\n${app.t('वडाले दिएको लिङ्क हो भने मात्र जोड्नुहोस्।', 'Only connect if the ward gave you this link.')}'),
      actions: [TextButton(onPressed: () => Navigator.pop(c, false), child: Text(app.t('होइन', 'No'))), FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(app.t('जोड्नुहोस्', 'Connect')))],
    ));
    if (yes != true) return;
    try { await app.connect(server); } catch (e) { if (mounted) tell(context, app.problem(e)); }
  }

  @override
  void dispose() {
    app.openAlert.removeListener(_openAlert);
    app.askConnect.removeListener(_askConnect);
    app.openPage.removeListener(_openPage);
    super.dispose();
  }

  double get _level {
    var most = 0.0;
    for (final r in (app.home?['rivers'] as List?) ?? const []) {
      final top = (r['danger_level'] ?? r['warning_level']) as num?;
      if (r['old'] == true || top == null || top == 0) continue;
      most = [most, (r['value'] as num) / top].reduce((a, b) => a > b ? a : b);
    }
    return most;
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: app,
    builder: (context, _) {
      final look = Look.of(context);
      final signedIn = app.token != null && app.home != null;
      final items = [
        (Icons.home_outlined, Icons.home_rounded, app.t('गृह', 'Home')), (Icons.notifications_none_rounded, Icons.notifications_rounded, app.t('सूचना', 'Alerts')),
        (Icons.volunteer_activism_outlined, Icons.volunteer_activism_rounded, app.t('मद्दत', 'Help')), (Icons.person_outline_rounded, Icons.person_rounded, app.t('म', 'Me')),
      ];
      return PopScope(
        canPop: tab == 0,
        onPopInvokedWithResult: (done, _) { if (!done) setState(() => tab = 0); },
        child: Scaffold(
          extendBody: true,
          body: RiverBackground(
            level: _level,
            child: BackdropGroup(
              child: SafeArea(
                bottom: false,
                child: !app.ready ? const Center(child: CircularProgressIndicator())
                    : app.token == null ? (app.intro ? const AuthScreen() : const WelcomeScreen())
                    : app.home == null ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [const CircularProgressIndicator(), const SizedBox(height: 16), if (app.offline) ...[Text(app.problem(const Problem('NO_NETWORK')), textAlign: TextAlign.center), TextButton(onPressed: app.refresh, child: Text(app.t('फेरि गर्नुहोस्', 'Try again')))]]))
                    : IndexedStack(index: tab, children: [HomeTab(onHelp: () => setState(() => tab = 2), onMe: () => setState(() => tab = 3)), const AlertsTab(), const HelpTab(), const MeTab()]),
              ),
            ),
          ),
          bottomNavigationBar: !signedIn ? null : SafeArea(
            minimum: const EdgeInsets.fromLTRB(14, 0, 14, 12),
            child: Glass(
              radius: 30, padding: const EdgeInsets.all(6),
              child: Row(children: [
                for (final (i, (icon, on, text)) in items.indexed)
                  Expanded(
                    child: Semantics(
                      selected: tab == i, button: true,
                      child: InkWell(
                        borderRadius: BorderRadius.circular(24), onTap: () => setState(() => tab = i),
                        child: AnimatedContainer(
                          duration: const Duration(milliseconds: 200), padding: const EdgeInsets.symmetric(vertical: 7),
                          decoration: BoxDecoration(color: tab == i ? look.accent.withValues(alpha: 0.16) : Colors.transparent, borderRadius: BorderRadius.circular(24)),
                          child: Column(mainAxisSize: MainAxisSize.min, children: [
                            Badge(isLabelVisible: i == 1 && app.activeAlerts.any((a) => a['reply'] == null), child: Icon(tab == i ? on : icon, color: tab == i ? look.accent : look.ink)),
                            Text(text, style: TextStyle(fontSize: 13, fontWeight: tab == i ? FontWeight.w700 : FontWeight.w500, color: tab == i ? look.accent : look.ink)),
                          ]),
                        ),
                      ),
                    ),
                  ),
              ]),
            ),
          ),
        ),
      );
    },
  );
}
