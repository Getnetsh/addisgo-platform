package instrumented;
import equiv.checking.symbex.UnInterpreted;
import java.util.*;
public class ISolutionV1ARDiff{
    public static int[] ardiffObserveList(int[] ardiffElements) {
        java.util.List<Integer> ardiffList = null;
        if (ardiffElements != null) {
            ardiffList = new java.util.ArrayList<Integer>(4);
            for (int i = 0; i < ardiffElements.length; i++) {
                ardiffList.add(new Integer(ardiffElements[i]));
            }
        }
        int ardiffReturn = update(ardiffList);
        int ardiffSize = ardiffList == null ? 0 : ardiffList.size();
        if (ardiffSize > 3) {
            return new int[5];
        }
        int[] ardiffObservation = new int[ardiffSize + 1];
        ardiffObservation[0] = ardiffReturn;
        for (int i = 0; i < ardiffSize; i++) {
            ardiffObservation[i + 1] = ardiffList.get(i);
        }
        return ardiffObservation;
    }
    public static int update(List<Integer> list) {
if (list != null && list.size() < 3) { list.add(17); }
return 0;
}
public static int ardiffObserveList_sym(int Unp0_0,int Unp0_1,int Unp0_2,int Unp0_len,int UnpArrayResult){
int[] Unp0;
if (Unp0_len < 0) Unp0 = null;
else if (Unp0_len <= 0) Unp0 = new int[]{};
else if (Unp0_len == 1) Unp0 = new int[]{Unp0_0};
else if (Unp0_len == 2) Unp0 = new int[]{Unp0_0,Unp0_1};
else Unp0 = new int[]{Unp0_0,Unp0_1,Unp0_2};
int[] ardiffResult = ardiffObserveList(Unp0);
if (ardiffResult != null && ardiffResult.length > 4) {
System.out.println("[ARDIFF] int[] return length exceeds bound"); return 0; }
if (UnpArrayResult <= 0) return ardiffResult == null ? -1 : ardiffResult.length;
if (UnpArrayResult == 1) return ardiffResult != null && ardiffResult.length > 0 ? ardiffResult[0] : 0;
if (UnpArrayResult == 2) return ardiffResult != null && ardiffResult.length > 1 ? ardiffResult[1] : 0;
if (UnpArrayResult == 3) return ardiffResult != null && ardiffResult.length > 2 ? ardiffResult[2] : 0;
if (UnpArrayResult == 4) return ardiffResult != null && ardiffResult.length > 3 ? ardiffResult[3] : 0;
if (UnpArrayResult == 5) return Unp0 != null && Unp0.length > 0 ? Unp0[0] : 0;
if (UnpArrayResult == 6) return Unp0 != null && Unp0.length > 1 ? Unp0[1] : 0;
if (UnpArrayResult == 7) return Unp0 != null && Unp0.length > 2 ? Unp0[2] : 0;
return 0;
}
public static void main(String[] args){
ISolutionV1ARDiff temp = new ISolutionV1ARDiff();
temp.ardiffObserveList_sym(1,1,1,3,0);
}
}
