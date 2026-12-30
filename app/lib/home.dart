import 'package:material_ui/material_ui.dart';

import 'alert_screen.dart';
import 'glass.dart';
import 'me.dart';
import 'native.dart';
import 'state.dart';
import 'update.dart';

const riskWords = {'normal': ('सामान्य', 'Normal'), 'watch': ('ध्यान दिनुहोस्', 'Watch'), 'warning': ('सतर्क', 'Warning'), 'danger': ('खतरा', 'Danger')};

String reasonText(Json r) {
  final v = (r['value'] as num?)?.toStringAsFixed(1), l = r['limit'], s = r['station'];
  return switch (r['code']) {
    'above_danger' => app.t('$s: पानी $v मि, खतरा तहभन्दा माथि', '$s: $v m, above the danger level'),
    'above_warning' => app.t('$s: पानी $v मि, सतर्कता तहभन्दा माथि', '$s: $v m, above the warning level'),
    'rising_to_warning' => app.t('$s: पानी छिटो बढ्दैछ', '$s: the water is rising fast'),
    'near_warning' => app.t('$s: पानी $v मि, सतर्कता तह $l मि नजिक', '$s: $v m, close to the warning level of $l m'),
    'heavy_rain_now' => app.t('$s: भारी वर्षा भइरहेको छ', '$s: heavy rain'),
    'rain_forecast' => app.t('आगामी 24 घण्टामा धेरै वर्षा हुन सक्छ (${r['mm']} मिमि)', 'Heavy rain possible in the next 24 hours (${r['mm']} mm)'),
    'river_forecast' => app.t('केही दिनमा नदी निकै बढ्न सक्छ', 'The river may rise a lot in the coming days'),
    _ => '',
  };
}

class HomeTab extends LiveTab {
  const HomeTab({super.key, required this.onHelp, required this.onMe});
  final VoidCallback onHelp, onMe;

  @override
  Widget show(BuildContext context) {
    final look = Look.of(context);
    final text = Theme.of(context).textTheme;
    final h = app.home!, ward = h['ward'] as Json, me = app.me;
    final level = ward['risk_level'] as String;
    final (ne, en) = riskWords[level]!;
    final reasons = (((ward['risk'] as Json)['reasons'] as List?) ?? []).cast<Json>();
    final missing = app.permissions.entries.where((p) => !p.value).map((p) => p.key).toList();
    final rain = ((ward['forecast'] as Json?)?['rain'] as List?) ?? [];
    final now = DateTime.now();
    final next24 = rain.where((x) => DateTime.parse(x['time'] as String).isBefore(now.add(const Duration(hours: 24)))).fold<double>(0, (a, x) => a + (x['mm'] as num));
    return RefreshIndicator(
      onRefresh: app.refresh,
      child: ListView(padding: const EdgeInsets.fromLTRB(16, 10, 16, 130), children: [
        Row(children: [
          Semantics(button: true, label: app.t('म', 'Me'), child: GestureDetector(onTap: onMe, child: const Face(size: 50))), const SizedBox(width: 12),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(app.t('नमस्ते, ${me['name']}', 'Namaste, ${me['name']}'), maxLines: 1, overflow: TextOverflow.ellipsis, style: text.titleLarge?.copyWith(fontWeight: FontWeight.w700)),
            Text(app.address, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: look.ink)),
          ])),
          _Connection(),
        ]),
        const SizedBox(height: 14),
        for (final a in app.activeAlerts) Padding(padding: const EdgeInsets.only(bottom: 14), child: ActiveAlert(a)),
        if (missing.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 14), child: AllowCard(missing)),
        if (app.showUpdate) const Padding(padding: EdgeInsets.only(bottom: 14), child: UpdateCard()),
        Glass(
          padding: const EdgeInsets.all(22),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(app.t('अहिले बाढीको जोखिम', 'Flood risk now'), style: TextStyle(color: look.soft)),
            Row(children: [Icon(riskIcon(level), size: 40, color: look.risk(level)), const SizedBox(width: 12), Expanded(child: Text(app.t(ne, en), style: text.displaySmall?.copyWith(fontWeight: FontWeight.w800, color: look.risk(level))))]),
            const SizedBox(height: 6),
            if (reasons.isEmpty) Text(app.t('नदीको सतह र वर्षा अहिले सामान्य छ।', 'River levels and rain are normal now.')) else for (final r in reasons) Text(reasonText(r), style: const TextStyle(fontWeight: FontWeight.w600)),
            const SizedBox(height: 4),
            Text(app.t('यो अनुमान हो। नदी बढेको देखे वडाको सूचना नपर्खी अग्लो ठाउँमा जानुहोस्।', 'This is an estimate. If you see the river rising, go to high ground without waiting for an alert.'), style: TextStyle(fontSize: 14, color: look.soft)),
          ]),
        ),
        const SizedBox(height: 14),
        BigButton(app.t('मद्दत माग्नुहोस्', 'Ask for help'), icon: Icons.volunteer_activism_rounded, color: Look.fill('danger'), onPressed: onHelp),
        if (!app.wardJoined) Padding(padding: const EdgeInsets.only(top: 14), child: Glass(child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Icon(Icons.info_outline_rounded, color: look.accent), const SizedBox(width: 12), Expanded(child: Text(app.t('तपाईंको वडा कार्यालय अझै सुनियोमा जोडिएको छैन। नदी र वर्षाको खबर आउँछ, तर मद्दतका लागि 100 वा 102 मा फोन गर्नुहोस्।', 'Your ward office has not joined Suniyo yet. River and rain news comes, but for help call 100 or 102.')))]))),
        if (me['verification_status'] == 'unverified' || me['verification_status'] == 'rejected') Padding(padding: const EdgeInsets.only(top: 14), child: Glass(onTap: () => openKyc(context), child: Row(children: [
          Icon(kycWords().$3, size: 34, color: look.risk(kycWords().$4)), const SizedBox(width: 14), Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(kycWords().$1, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 17)), Text(kycWords().$2, style: TextStyle(fontSize: 15, color: look.soft))])), const Icon(Icons.chevron_right_rounded),
        ]))),
        Heading(app.t('नजिकका नदी', 'Nearby rivers')),
        Glass(child: Column(children: [
          for (final (i, r) in (h['rivers'] as List).cast<Json>().indexed) ...[if (i > 0) Divider(color: look.line, height: 24), RiverRow(r)],
          if ((h['rivers'] as List).isEmpty) Text(app.t('नदीको तथ्याङ्क आउँदैछ।', 'River data is on its way.')),
        ])),
        if (rain.isNotEmpty) ...[
          Heading(app.t('वर्षा', 'Rain')),
          Glass(child: Row(children: [Icon(Icons.water_drop_outlined, color: look.accent), const SizedBox(width: 12), Expanded(child: Text(app.t('आगामी 24 घण्टामा', 'Next 24 hours'))), Text('${next24.round()} mm', style: text.titleLarge?.copyWith(fontWeight: FontWeight.w700))])),
        ],
        Padding(padding: const EdgeInsets.fromLTRB(6, 14, 6, 0), child: Text('${app.t('स्रोत', 'Sources')}: BIPAD Portal (hydrology.gov.np), Open-Meteo', style: const TextStyle(fontSize: 13))),
      ]),
    );
  }
}

class _Connection extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    final good = app.online;
    final look = Look.of(context);
    return Semantics(
      liveRegion: true,
      label: good ? app.t('जोडिएको', 'Connected') : null,
      child: Glass(radius: 20, padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8), child: Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(good ? Icons.sensors_rounded : Icons.sensors_off_rounded, size: 20, color: look.risk(good ? 'normal' : 'warning')),
        if (!good) Padding(padding: const EdgeInsets.only(left: 6), child: Text(app.t('नेटवर्क छैन', 'No network'), style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: look.risk('warning')))),
      ])),
    );
  }
}

class RiverRow extends StatelessWidget {
  const RiverRow(this.r, {super.key});
  final Json r;
  @override
  Widget build(BuildContext context) {
    final look = Look.of(context);
    final value = (r['value'] as num).toDouble(), warning = (r['warning_level'] as num?)?.toDouble(), danger = (r['danger_level'] as num?)?.toDouble();
    final top = (danger ?? warning) == null ? null : (danger ?? warning)! * 1.1;
    final change = (r['change'] as num?)?.toDouble();
    final color = danger != null && value >= danger ? 'danger' : warning != null && value >= warning ? 'warning' : 'info';
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
        Expanded(child: Text('${r['name']}', style: const TextStyle(fontWeight: FontWeight.w600))), const SizedBox(width: 8),
        if (change != null && change.abs() >= 0.03) Icon(change > 0 ? Icons.arrow_upward_rounded : Icons.arrow_downward_rounded, size: 20, color: look.risk(change > 0 ? 'warning' : 'normal'), semanticLabel: change > 0 ? app.t('बढ्दैछ', 'rising') : app.t('घट्दैछ', 'falling')),
        Text('${value.toStringAsFixed(2)} m', style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700)),
      ]),
      if (top != null) Padding(
        padding: const EdgeInsets.symmetric(vertical: 7),
        child: SizedBox(height: 16, child: LayoutBuilder(builder: (_, box) => Stack(alignment: Alignment.centerLeft, children: [
          Container(height: 10, decoration: BoxDecoration(color: look.line, borderRadius: BorderRadius.circular(5))),
          Container(height: 10, width: box.maxWidth * (value / top).clamp(0.0, 1.0), decoration: BoxDecoration(color: look.risk(color), borderRadius: BorderRadius.circular(5))),
          for (final (at, l) in [(warning, 'warning'), (danger, 'danger')]) if (at != null) Positioned(left: box.maxWidth * at / top - 1, child: Container(width: 3, height: 16, color: look.risk(l))),
        ]))),
      ),
      Text([if (warning != null) '${app.t('सतर्कता', 'Warning')} $warning m', if (danger != null) '${app.t('खतरा', 'danger')} $danger m'].join(', '), style: TextStyle(fontSize: 14, color: look.soft)),
      Text('${when(r['measured_at'] as String)}${r['old'] == true ? app.t(', पुरानो मापन', ', old reading') : ''}', style: TextStyle(fontSize: 14, color: r['old'] == true ? look.risk('warning') : look.soft)),
    ]);
  }
}

/// Three phone settings decide whether an alert is heard. Asked in plain words, one press each.
class AllowCard extends StatelessWidget {
  const AllowCard(this.missing, {super.key});
  final List<String> missing;
  @override
  Widget build(BuildContext context) => Glass(
    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text(app.t('सूचना नछुटोस् भन्नाका लागि', 'So that you never miss an alert'), style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
      for (final m in missing) ...[
        const SizedBox(height: 10),
        Text(switch (m) {
          'notifications' => app.t('सूचना देखाउन अनुमति चाहिन्छ।', 'The app needs permission to show alerts.'),
          'battery' => app.t('ब्याट्री बचतले एप सुताइदिन्छ। यो एपलाई सधैँ चल्न दिनुहोस्।', 'Battery saving puts the app to sleep. Let this app always run.'),
          _ => app.t('फोन लक हुँदा पनि खतराको सूचना देखिन अनुमति दिनुहोस्।', 'Let danger alerts show when the phone is locked.'),
        }),
        const SizedBox(height: 6),
        OutlinedButton(style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48), foregroundColor: Look.of(context).accent), onPressed: () => Native.allow(m), child: Text(app.t('अनुमति दिनुहोस्', 'Allow'))),
      ],
    ]),
  );
}
