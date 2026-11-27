import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { collection, doc, getDoc, getDocs, addDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { fetchComplianceNewsWithDiagnostics } from '@/ai/flows/news-flow';
import type { NewsItem } from '@/types/compliance';

// Cet endpoint peut être appelé par un service de cron (ex: Vercel Cron, GitHub Actions)
// ou manuellement via un outil comme Postman/Curl.
// URL: /api/notifications/webhook

export async function POST(request: Request) {
    try {
        // Sécurité : Vérifier le token d'autorisation envoyé par Vercel Cron
        const authHeader = request.headers.get('Authorization');
        if (process.env.NODE_ENV === 'production' && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        if (!db) {
            return NextResponse.json({ error: 'Firebase not configured' }, { status: 500 });
        }

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        // 1. Récupérer tous les utilisateurs actifs pour leur envoyer les notifications
        const usersSnap = await getDocs(collection(db, 'users'));
        const users = usersSnap.docs.map((d: any) => ({ id: d.id, ...d.data() }));

        let notificationsCreated = 0;
        let flashAlertsCreated = 0;

        // 2. Récupérer les événements de la timeline globale
        const timelineDocRef = doc(db, 'timeline', 'events');
        const timelineSnap = await getDoc(timelineDocRef);
        
        if (timelineSnap.exists()) {
            const { events } = timelineSnap.data();
            if (events && Array.isArray(events)) {
                // Analyser chaque événement pour chaque utilisateur
                for (const event of events) {
                    if (event.validated) continue;

                    const deadline = new Date(event.date);
                    deadline.setHours(0, 0, 0, 0);

                    const diffTime = deadline.getTime() - today.getTime();
                    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

                    let title = '';
                    let message = '';

                    if (diffDays === 7) {
                        title = 'Rappel Conformité J-7';
                        message = `L'échéance "${event.title}" arrive dans une semaine (${event.date}).`;
                    } else if (diffDays === 3) {
                        title = '⚠️ Alerte Conformité J-3';
                        message = `Important : "${event.title}" est dans 3 jours !`;
                    } else if (diffDays === 0) {
                        title = '🚨 ÉCHÉANCE AUJOURD\'HUI';
                        message = `Alerte critique : C'est aujourd'hui la date limite pour "${event.title}".`;
                    }

                    if (title && message) {
                        for (const user of users) {
                            const userNotifsRef = collection(db, 'users', user.id, 'notifications');
                            const tag = `${event.id}_${diffDays}_${today.toISOString().split('T')[0]}`;
                            
                            await addDoc(userNotifsRef, {
                                title,
                                message,
                                type: 'deadline',
                                eventId: event.id,
                                diffDays,
                                createdAt: serverTimestamp(),
                                read: false,
                                tag: tag
                            });
                            notificationsCreated++;
                        }
                    }
                }
            }
        }

        // 3. Veille Réglementaire Automatique : JORT, CGA, CNLCT, CTAF
        try {
            const { items } = await fetchComplianceNewsWithDiagnostics();
            if (items && Array.isArray(items) && items.length > 0) {
                const cronSeenDocRef = doc(db, 'news', 'cron_seen_flash_urls');
                const cronSeenSnap = await getDoc(cronSeenDocRef);
                const seenUrls: string[] = cronSeenSnap.exists() ? (cronSeenSnap.data()?.seenUrls || []) : [];
                const seenUrlsSet = new Set<string>(seenUrls);

                for (const item of items) {
                    const isFlashOrOfficial = Boolean(
                        item.isFlash ||
                        item.source === 'JORT' ||
                        item.source === 'CGA' ||
                        item.source === 'CTAF' ||
                        item.source === 'CNLCT'
                    );

                    if (!isFlashOrOfficial) continue;

                    const itemKey = item.id || item.url || item.title;
                    if (seenUrlsSet.has(itemKey)) continue;

                    // Vérifier la fraîcheur du texte (moins de 7 jours)
                    const itemDate = new Date(item.date);
                    const ageInDays = !isNaN(itemDate.getTime()) ? (today.getTime() - itemDate.getTime()) / (1000 * 60 * 60 * 24) : 0;
                    if (ageInDays > 7 || ageInDays < -1) continue;

                    // 1) Enregistrer l'alerte officielle dédupliquée dans identifiedRegulations
                    await addDoc(collection(db, 'identifiedRegulations'), {
                        title: item.title,
                        source: item.source || 'JORT',
                        publicationDate: item.date || today.toISOString().split('T')[0],
                        summary: item.description || item.title,
                        criticality: (item.isFlash || item.source === 'JORT' || item.source === 'CGA') ? 'Haute' : 'Moyenne',
                        status: 'Nouveau',
                        type: 'Nouvelle loi',
                        openAccessUrl: item.openAccessUrl || item.url || '',
                        impactLevel: 'Élevé',
                        sourceRiskId: '',
                        detectedAt: new Date().toISOString(),
                        origin: 'CRON_AUTO_VEILLE'
                    });
                    flashAlertsCreated++;

                    // 2) Diffuser une notification push interne à chaque utilisateur
                    for (const user of users) {
                        const userNotifsRef = collection(db, 'users', user.id, 'notifications');
                        await addDoc(userNotifsRef, {
                            title: `🚨 Flash Veille : ${item.source}`,
                            message: `Nouveau texte réglementaire détecté : "${item.title.substring(0, 95)}..."`,
                            type: 'regulatory_flash',
                            source: item.source,
                            sourceUrl: item.openAccessUrl || item.url || '',
                            createdAt: serverTimestamp(),
                            read: false,
                            tag: `flash_${itemKey}_${today.toISOString().split('T')[0]}`
                        });
                        notificationsCreated++;
                    }

                    seenUrlsSet.add(itemKey);
                }

                // Sauvegarder les clés traitées (conserver les 250 plus récentes)
                const updatedList = Array.from(seenUrlsSet).slice(-250);
                await setDoc(cronSeenDocRef, {
                    seenUrls: updatedList,
                    lastRun: new Date().toISOString(),
                    lastFlashCount: flashAlertsCreated
                }, { merge: true });
            }
        } catch (newsErr) {
            console.error('Erreur lors de la veille réglementaire auto du Cron:', newsErr);
        }

        return NextResponse.json({ 
            success: true, 
            notificationsCreated,
            flashAlertsCreated,
            message: `${notificationsCreated} notifications et ${flashAlertsCreated} alertes de veille générées.` 
        });

    } catch (error: any) {
        console.error('Webhook Error:', error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}

// Supporte aussi GET pour tester facilement dans le navigateur
export async function GET(request: Request) {
    return POST(request);
}
