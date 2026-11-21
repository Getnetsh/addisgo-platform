package instrumented;
import equiv.checking.symbex.UnInterpreted;
import java.util.*;
public class SolutionV1 {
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
}
