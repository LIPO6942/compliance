import React from "react";
import { AppLayout } from "@/components/layout/AppLayout";
import { ActivityLogProvider } from "@/contexts/ActivityLogContext";
import { LegalBasesProvider } from "@/contexts/LegalBasesContext";
import { PlanDataProvider } from "@/contexts/PlanDataContext";
import { DocumentsProvider } from "@/contexts/DocumentsContext";
import { IdentifiedRegulationsProvider } from "@/contexts/IdentifiedRegulationsContext";
import { TrainingDataProvider } from "@/contexts/TrainingDataContext";
import { RiskMappingProvider } from "@/contexts/RiskMappingContext";
import { KeywordsProvider } from "@/contexts/KeywordsContext";
import { DocumentTypesProvider } from "@/contexts/DocumentTypesContext";
import { NewsProvider } from "@/contexts/NewsContext";
import { TeamProvider } from "@/contexts/TeamContext";
import { TimelineProvider } from "@/contexts/TimelineContext";
import { EcosystemProvider } from "@/contexts/EcosystemContext";
import { NotificationProvider } from "@/contexts/NotificationContext";
import { RequirementsProvider } from "@/contexts/RequirementsContext";
import { MatrixConfigProvider } from "@/contexts/MatrixConfigContext";
import { MemoProvider } from "@/contexts/MemoContext";
import { RegulatoryWatchProvider } from "@/contexts/RegulatoryWatchContext";
import { AuthGuard } from "@/components/auth/AuthGuard";

export default function ApplicationGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthGuard>
      <ActivityLogProvider>
        <LegalBasesProvider>
          <PlanDataProvider>
            <DocumentsProvider>
              <DocumentTypesProvider>
                <IdentifiedRegulationsProvider>
                  <TrainingDataProvider>
                    <RiskMappingProvider>
                      <KeywordsProvider>
                        <NewsProvider>
                          <TeamProvider>
                            <TimelineProvider>
                              <NotificationProvider>
                                <EcosystemProvider>
                                  <RequirementsProvider>
                                    <MatrixConfigProvider>
                                      <MemoProvider>
                                        <RegulatoryWatchProvider>
                                          <AppLayout>{children}</AppLayout>
                                        </RegulatoryWatchProvider>
                                      </MemoProvider>
                                    </MatrixConfigProvider>
                                  </RequirementsProvider>
                                </EcosystemProvider>
                              </NotificationProvider>
                            </TimelineProvider>
                          </TeamProvider>
                        </NewsProvider>
                      </KeywordsProvider>
                    </RiskMappingProvider>
                  </TrainingDataProvider>
                </IdentifiedRegulationsProvider>
              </DocumentTypesProvider>
            </DocumentsProvider>
          </PlanDataProvider>
        </LegalBasesProvider>
      </ActivityLogProvider>
    </AuthGuard>
  );
}
