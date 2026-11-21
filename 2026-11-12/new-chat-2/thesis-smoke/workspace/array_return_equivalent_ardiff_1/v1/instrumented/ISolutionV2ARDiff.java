package instrumented;
import equiv.checking.symbex.UnInterpreted;
public class ISolutionV2ARDiff{
 public static int[] snippet(int x) {
int[] result = new int[2];
result[0] = x;
return result;
 }
public static int snippet_sym(int Unp0,int UnpArrayResult){
int[] ardiffResult = snippet(Unp0);
if (ardiffResult != null && ardiffResult.length > 4) {
System.out.println("[ARDIFF] int[] return length exceeds bound"); return 0; }
if (UnpArrayResult <= 0) return ardiffResult == null ? -1 : ardiffResult.length;
if (ardiffResult == null || UnpArrayResult > ardiffResult.length) return 0;
if (UnpArrayResult == 1) return ardiffResult[0];
if (UnpArrayResult == 2) return ardiffResult[1];
if (UnpArrayResult == 3) return ardiffResult[2];
if (UnpArrayResult == 4) return ardiffResult[3];
return 0;
}
public static void main(String[] args){
ISolutionV2ARDiff temp = new ISolutionV2ARDiff();
temp.snippet_sym(1,0);
}
}
