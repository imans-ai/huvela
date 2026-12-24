export interface MatrixRow {
  relationshipId: string;
  certificationCode: string;
  title: string;
  name: string | null;
  groupId: string | null;
  groupLabel: string | null;
  status: string;
  validUntil: string | null;
  due: string;
}
